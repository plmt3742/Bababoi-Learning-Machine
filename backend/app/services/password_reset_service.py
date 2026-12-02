"""线上密码申请与审批（BE-030 / 28 号文档 §5）。

安全口径：
- 提交端对任何输入都返回同一个 202，不暴露用户名是否存在（未命中不建单）；
- 同一学生只允许一条 pending：并发靠 DB 唯一索引兜底，重复提交对外仍是幂等 202；
- 审批 / 拒绝 / 重发都用条件 UPDATE 抢状态，并发只有一个成功，其余 409；
- 临时密码只在审批响应里出现一次，不写库、不写日志、不写审计；
- 重置、会话吊销与审计同一事务：审计失败则回滚，临时密码不生效。
"""
from __future__ import annotations

import secrets
from datetime import datetime, timedelta

from fastapi import Request
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import ApiError, ErrorCode
from app.core.rate_limit import SlidingWindowLimiter
from app.core.security import hash_password
from app.db.base import utcnow
from app.models import PasswordResetRequest, User
from app.schemas.auth import PasswordResetSubmitRequest
from app.services import audit_service, auth_service

TEMP_PASSWORD_LENGTH = 12
# 去掉 0/O/1/l/I 等易混淆字符：管理员要靠微信/口头转给学生，抄错一次就白跑一轮。
_TEMP_PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789"
TEMP_PASSWORD_TTL = timedelta(hours=24)

# 申请按 IP + 用户名两层限速。**不存在用户名也计数**——只对存在的账号计数，
# 限流本身就成了账号枚举器。额度在 settings（全班共用 NAT 时 10/h 会被第 11 个
# 忘记密码的学生打满）；重复提交「已有 pending」不记用户名额度（连点不该把自己
# 锁死），但 IP 桶照常计数，避免已知账号被单 IP 无限重放。
password_reset_ip_limiter = SlidingWindowLimiter(
    f"{settings.password_reset_ip_rate_limit}/{settings.password_reset_ip_rate_window_s} seconds",
    code=ErrorCode.AUTH_RATE_LIMITED,
    message="申请过于频繁，请稍后再试",
)
password_reset_user_limiter = SlidingWindowLimiter(
    f"{settings.password_reset_user_rate_limit}/{settings.password_reset_user_rate_window_s} seconds",
    code=ErrorCode.AUTH_RATE_LIMITED,
    message="申请过于频繁，请稍后再试",
)

# pending 唯一索引冲突在两种方言下的报错形态不同：
# SQLite 报列名（UNIQUE constraint failed: password_reset_requests.user_id），
# MySQL 报索引名（Duplicate entry ... for key '...uq_password_reset_requests_pending_user'）。
# 只吞这一种；其它完整性错误照常抛，别让学生以为提交成功、队列里其实没有。
_PENDING_CONFLICT_MARKERS = (
    "uq_password_reset_requests_pending_user",
    "password_reset_requests.user_id",
)


def _is_pending_conflict(exc: IntegrityError) -> bool:
    message = str(exc.orig)
    return any(marker in message for marker in _PENDING_CONFLICT_MARKERS)


def generate_temp_password() -> str:
    return "".join(
        secrets.choice(_TEMP_PASSWORD_ALPHABET) for _ in range(TEMP_PASSWORD_LENGTH)
    )


def submit(
    session: Session, data: PasswordResetSubmitRequest, ip: str, request: Request
) -> None:
    """公开申请：无论账号是否存在，调用方看到的都是 202。"""
    username = data.username.strip()
    username_key = username.casefold()
    password_reset_ip_limiter.check("password-reset-ip", ip)
    password_reset_user_limiter.check("password-reset-user", username_key)

    user = session.scalar(select(User).where(User.username == username))
    if user is None:
        # 未命中不建单，但**要记账**：不记的话攻击者可以无限提交做账号枚举/刷接口
        password_reset_ip_limiter.record("password-reset-ip", ip)
        password_reset_user_limiter.record("password-reset-user", username_key)
        return
    pending = session.scalar(
        select(PasswordResetRequest.id).where(
            PasswordResetRequest.user_id == user.id,
            PasswordResetRequest.status == "pending",
        )
    )
    if pending is not None:
        # 幂等 202，不重复建单；不记用户名额度（连点不该被限流），
        # 但 IP 桶必须计数，否则已知存在 pending 的账号可被无限重放。
        password_reset_ip_limiter.record("password-reset-ip", ip)
        return

    password_reset_ip_limiter.record("password-reset-ip", ip)
    password_reset_user_limiter.record("password-reset-user", username_key)
    session.add(
        PasswordResetRequest(
            user_id=user.id,
            username=user.username,
            submitted_email=data.email,
            reason=data.reason,
            ip=ip,
            user_agent=(request.headers.get("user-agent") or "")[:255],
        )
    )
    try:
        session.commit()
    except IntegrityError as exc:
        # 并发重复提交：pending 唯一索引兜底，对外仍是幂等 202；
        # 其它完整性错误照常抛（吞掉的话学生会以为提交成功、队列里其实没有）
        session.rollback()
        if not _is_pending_conflict(exc):
            raise


def _load_pair(
    session: Session, admin: User, request_id: int
) -> tuple[PasswordResetRequest, User]:
    row = session.get(PasswordResetRequest, request_id)
    if row is None:
        raise ApiError(ErrorCode.NOT_FOUND, "密码申请不存在", 404)
    user = session.get(User, row.user_id)
    if user is None:
        raise ApiError(ErrorCode.NOT_FOUND, "申请人已不存在", 404)
    # 审批时目标为管理员/自己/禁用账号一律拒绝；提交端仍是 202，不暴露账号状态。
    if user.id == admin.id or user.role != "student" or user.disabled_at is not None:
        raise ApiError(
            ErrorCode.RESET_REQUEST_STATE_INVALID, "该申请不能通过审批", 409
        )
    return row, user


def approve(
    session: Session,
    admin: User,
    request_id: int,
    *,
    reason: str,
    verified: bool,
    delivery_channel: str,
    request: Request | None = None,
) -> tuple[PasswordResetRequest, str, datetime, int]:
    """通过申请：发临时密码、强制改密、踢掉旧会话；返回明文（只此一次）。"""
    if not verified:
        raise ApiError(ErrorCode.VALIDATION_ERROR, "请先核验申请人身份", 400)
    row, user = _load_pair(session, admin, request_id)

    now = utcnow()
    expires = now + TEMP_PASSWORD_TTL
    temp_password = generate_temp_password()
    # 条件 UPDATE 抢状态：并发两个管理员同时点通过，只有一个 rowcount=1
    claimed = session.execute(
        update(PasswordResetRequest)
        .where(
            PasswordResetRequest.id == request_id,
            PasswordResetRequest.status == "pending",
        )
        .values(
            status="approved",
            reviewed_by=admin.username,
            reviewed_at=now,
            review_note=reason,
            expires_at=expires,
            delivery_channel=delivery_channel or None,
        )
    )
    if claimed.rowcount == 0:
        raise ApiError(
            ErrorCode.RESET_REQUEST_STATE_INVALID, "申请状态已变化，请刷新后重试", 409
        )

    user.password_hash = hash_password(temp_password)
    user.must_change_password = True
    user.temp_password_expires_at = expires
    user.token_version = auth_service.bump_token_version(session, user.id)
    log = audit_service.record(
        session,
        action="password_request.approve",
        request=request,
        actor=admin,
        target_type="password_request",
        target_id=row.id,
        target_label=row.username,
        target_owner_id=user.id,
        reason=reason,
        before={"status": "pending"},
        after={
            "status": "approved",
            "expires_at": expires.isoformat(),
            "delivery_channel": delivery_channel,
        },
    )
    session.commit()
    session.refresh(row)
    return row, temp_password, expires, log.id


def reject(
    session: Session, admin: User, request_id: int, *, reason: str, request: Request | None = None
) -> tuple[PasswordResetRequest, int]:
    row = session.get(PasswordResetRequest, request_id)
    if row is None:
        raise ApiError(ErrorCode.NOT_FOUND, "密码申请不存在", 404)

    now = utcnow()
    claimed = session.execute(
        update(PasswordResetRequest)
        .where(
            PasswordResetRequest.id == request_id,
            PasswordResetRequest.status == "pending",
        )
        .values(
            status="rejected",
            reviewed_by=admin.username,
            reviewed_at=now,
            review_note=reason,
        )
    )
    if claimed.rowcount == 0:
        raise ApiError(
            ErrorCode.RESET_REQUEST_STATE_INVALID, "申请状态已变化，请刷新后重试", 409
        )

    log = audit_service.record(
        session,
        action="password_request.reject",
        request=request,
        actor=admin,
        target_type="password_request",
        target_id=row.id,
        target_label=row.username,
        target_owner_id=row.user_id,
        reason=reason,
        before={"status": "pending"},
        after={"status": "rejected"},
    )
    session.commit()
    session.refresh(row)
    return row, log.id


def regenerate(
    session: Session, admin: User, request_id: int, request: Request | None = None
) -> tuple[PasswordResetRequest, str, datetime, int]:
    """重发临时密码：只对未兑现的 approved 有效；旧临时密码随 password_hash 覆盖立即失效。"""
    row, user = _load_pair(session, admin, request_id)
    if row.status != "approved":
        raise ApiError(
            ErrorCode.RESET_REQUEST_STATE_INVALID,
            "只有已通过的申请可以重发临时密码",
            409,
        )
    if row.used_at is not None:
        # 学生已经改完密码：再发临时密码会把新密码顶掉、再踢一次所有设备，
        # 而列表还显示「已兑现」——状态与事实相反。旧单不能反复兑现。
        raise ApiError(
            ErrorCode.RESET_REQUEST_STATE_INVALID,
            "该申请已兑现，如需重置请让学生重新申请",
            409,
        )

    now = utcnow()
    expires = now + TEMP_PASSWORD_TTL
    temp_password = generate_temp_password()
    # 条件 UPDATE 默认 synchronize_session="auto" 会把会话里的 row 改成新值，
    # 审计的 before 必须先取旧值，否则 before/after 记成同一个新过期时间。
    previous_expires_at = row.expires_at
    claimed = session.execute(
        update(PasswordResetRequest)
        .where(
            PasswordResetRequest.id == request_id,
            PasswordResetRequest.status == "approved",
            PasswordResetRequest.used_at.is_(None),
        )
        .values(expires_at=expires)
    )
    if claimed.rowcount == 0:
        raise ApiError(
            ErrorCode.RESET_REQUEST_STATE_INVALID,
            "该申请已兑现，如需重置请让学生重新申请",
            409,
        )

    user.password_hash = hash_password(temp_password)
    user.must_change_password = True
    user.temp_password_expires_at = expires
    user.token_version = auth_service.bump_token_version(session, user.id)
    log = audit_service.record(
        session,
        action="password_request.regenerate",
        request=request,
        actor=admin,
        target_type="password_request",
        target_id=row.id,
        target_label=row.username,
        target_owner_id=user.id,
        before={"status": "approved", "expires_at": previous_expires_at.isoformat() if previous_expires_at else None},
        after={"status": "approved", "expires_at": expires.isoformat()},
    )
    session.commit()
    session.refresh(row)
    return row, temp_password, expires, log.id
