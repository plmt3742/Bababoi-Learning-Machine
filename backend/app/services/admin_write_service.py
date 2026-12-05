"""管理端写操作：用户禁用/强制下线、任务重试/取消、AI 原始输出查看。

所有动作与审计同一事务：`audit_service.record` 只 add 不 commit，这里统一提交；
审计写失败时异常穿出，session 关闭回滚，业务改动不生效。
"""
from __future__ import annotations

from fastapi import Request
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import ApiError, ErrorCode
from app.db.base import utcnow
from app.models import AdminAlertAck, AiCallLog, GenerationTask, Question, User
from app.schemas.admin import AiLogRawRequest, UserStatusRequest
from app.services import (
    admin_audit_export,
    admin_serializers,
    admin_stats_service,
    audit_service,
    auth_service,
)
from app.services.ai_log import RAW_TEXT_LIMIT
from app.services.task_service import CANCEL_BLOCKED_MESSAGES
from app.utils.admin_time import to_display

ADMIN_MAX_RETRY = 3
# 人工重试上限独立于 worker 自动重试（settings.task_retry_limit），两者共用 retry_index


def _get_student(session: Session, user_id: int) -> User:
    user = session.get(User, user_id)
    if user is None or user.role != "student":
        raise ApiError(ErrorCode.NOT_FOUND, "用户不存在", 404)
    return user


def set_user_status(
    session: Session,
    admin: User,
    user_id: int,
    data: UserStatusRequest,
    request: Request | None = None,
) -> tuple[object, int]:
    """禁用/启用学生。禁用会 +1 `token_version` 全踢；启用不恢复旧会话。"""
    user = _get_student(session, user_id)
    before = {
        "status": "disabled" if user.disabled_at is not None else "active",
        "disabled_reason": user.disabled_reason,
    }
    if data.status == "disabled":
        reason = (data.reason or "").strip()
        user.disabled_at = utcnow()
        user.disabled_reason = reason
        user.token_version = auth_service.bump_token_version(session, user.id)
        action = "user.disable"
        after = {
            "status": "disabled",
            "disabled_reason": reason,
            "token_version": user.token_version,
        }
        audit_reason: str | None = reason
    else:
        user.disabled_at = None
        user.disabled_reason = None
        action = "user.enable"
        after = {"status": "active", "token_version": user.token_version}
        audit_reason = None

    log = audit_service.record(
        session,
        action=action,
        request=request,
        actor=admin,
        target_type="user",
        target_id=user.id,
        target_label=user.username,
        target_owner_id=user.id,
        before=before,
        after=after,
        reason=audit_reason,
    )
    session.commit()
    session.refresh(user)
    return admin_serializers.build_users(session, [user])[0], log.id


def force_logout(
    session: Session, admin: User, user_id: int, request: Request | None = None
) -> int:
    user = _get_student(session, user_id)
    before = {"token_version": user.token_version}
    user.token_version = auth_service.bump_token_version(session, user.id)
    log = audit_service.record(
        session,
        action="user.force_logout",
        request=request,
        actor=admin,
        target_type="user",
        target_id=user.id,
        target_label=user.username,
        target_owner_id=user.id,
        before=before,
        after={"token_version": user.token_version},
    )
    session.commit()
    return log.id


def _task_row(session: Session, task_id: int):
    row = session.execute(
        select(GenerationTask, User.username, Question.content_md)
        .join(User, GenerationTask.user_id == User.id)
        .outerjoin(Question, GenerationTask.question_id == Question.id)
        .where(GenerationTask.id == task_id)
    ).first()
    if row is None:
        raise ApiError(ErrorCode.TASK_NOT_FOUND, "任务不存在", 404)
    return row


def retry_task(
    session: Session, admin: User, task_id: int, request: Request | None = None
) -> tuple[object, int]:
    task, username, content = _task_row(session, task_id)
    parent = session.get(Question, task.question_id)
    if parent is None or parent.deleted_at is not None or parent.status == "hidden":
        raise ApiError(
            ErrorCode.VALIDATION_ERROR, "原题已删除或隐藏，无法重试", 400
        )
    before = {"status": task.status, "retry_index": task.retry_index}
    # update() 默认同步会话对象：先算好新值，别在 update 之后读 task.retry_index
    new_retry_index = task.retry_index + 1
    result = session.execute(
        update(GenerationTask)
        .where(
            GenerationTask.id == task_id,
            GenerationTask.status == "failed",
            GenerationTask.retry_index < ADMIN_MAX_RETRY,
        )
        .values(
            status="queued",
            error_code=None,
            error_message=None,
            retry_index=GenerationTask.retry_index + 1,
            # 回到排队态就不该再带上一轮的起止时间，否则详情时间线会多一条「已结束」
            started_at=None,
            finished_at=None,
        )
    )
    if result.rowcount == 0:
        session.refresh(task)
        if task.status != "failed":
            raise ApiError(
                ErrorCode.VALIDATION_ERROR, "只有失败的任务可以重试", 400
            )
        raise ApiError(
            ErrorCode.VALIDATION_ERROR,
            f"重试次数已达上限（{ADMIN_MAX_RETRY} 次）",
            400,
        )

    log = audit_service.record(
        session,
        action="task.retry",
        request=request,
        actor=admin,
        target_type="task",
        target_id=task.id,
        target_label=f"T-{task.id}",
        target_owner_id=task.user_id,
        before=before,
        after={"status": "queued", "retry_index": new_retry_index},
    )
    session.commit()
    session.refresh(task)
    return admin_serializers.build_task(task, username, content), log.id


def cancel_task(
    session: Session, admin: User, task_id: int, request: Request | None = None
) -> tuple[object, int]:
    task, username, content = _task_row(session, task_id)
    before = {"status": task.status}
    result = session.execute(
        update(GenerationTask)
        .where(
            GenerationTask.id == task_id,
            GenerationTask.status.in_(("queued", "running")),
        )
        .values(
            status="canceled",
            finished_at=utcnow(),
            error_code=None,
            error_message=None,
        )
    )
    if result.rowcount == 0:
        session.refresh(task)
        raise ApiError(
            ErrorCode.VALIDATION_ERROR,
            CANCEL_BLOCKED_MESSAGES.get(task.status, "任务当前状态不可取消"),
            400,
        )

    log = audit_service.record(
        session,
        action="task.cancel",
        request=request,
        actor=admin,
        target_type="task",
        target_id=task.id,
        target_label=f"T-{task.id}",
        target_owner_id=task.user_id,
        before=before,
        after={"status": "canceled"},
    )
    session.commit()
    session.refresh(task)
    return admin_serializers.build_task(task, username, content), log.id


def reveal_ai_log_raw(
    session: Session,
    admin: User,
    log_id: int,
    data: AiLogRawRequest,
    request: Request | None = None,
) -> tuple[str, bool, int]:
    row = session.get(AiCallLog, log_id)
    if row is None:
        raise ApiError(ErrorCode.NOT_FOUND, "AI 调用记录不存在", 404)
    full = row.raw_response or ""
    raw = full[:RAW_TEXT_LIMIT]
    truncated = len(full) > RAW_TEXT_LIMIT
    log = audit_service.record(
        session,
        action="ai_log.view_raw",
        request=request,
        actor=admin,
        target_type="ai_log",
        target_id=row.id,
        target_label=row.model,
        target_owner_id=row.user_id,
        reason=data.reason,
        # 审计只记读取规模，绝不把原始输出再存一份
        after={"chars": len(raw), "truncated": truncated},
    )
    session.commit()
    return raw, truncated, log.id


def ack_alert(
    session: Session,
    admin: User,
    key: str,
    note: str | None = None,
    request: Request | None = None,
):
    """确认告警：upsert admin_alert_acks，返回确认后的告警 DTO。"""
    now = utcnow()
    alert = next(
        (row for row in admin_stats_service.build_alerts(session, now) if row.id == key),
        None,
    )
    if alert is None:
        raise ApiError(ErrorCode.NOT_FOUND, "告警不存在或已恢复", 404)

    cleaned = (note or "").strip() or None

    def sync_ack() -> None:
        ack = session.get(AdminAlertAck, key)
        before = (
            None
            if ack is None
            else {"acknowledged_by": ack.acknowledged_by, "note": ack.note}
        )
        if ack is None:
            session.add(
                AdminAlertAck(
                    alert_key=key,
                    acknowledged_by=admin.username,
                    acknowledged_at=now,
                    note=cleaned,
                )
            )
        else:
            ack.acknowledged_by = admin.username
            ack.acknowledged_at = now
            ack.note = cleaned

        audit_service.record(
            session,
            action="alert.ack",
            request=request,
            actor=admin,
            target_type="alert",
            target_id=key,
            target_label=alert.title,
            before=before,
            after={"acknowledged_by": admin.username, "note": cleaned},
            reason=cleaned,
        )
        session.commit()

    try:
        sync_ack()
    except IntegrityError:
        # 两个管理员同时首次确认：主键冲突后回滚，重试一次走 update 分支
        session.rollback()
        sync_ack()

    refreshed = next(
        (
            row
            for row in admin_stats_service.build_alerts(session, utcnow())
            if row.id == key
        ),
        None,
    )
    if refreshed is not None:
        return refreshed
    # 确认瞬间规则恢复：仍返回一条带确认状态的快照，避免前端把 200 当成失败
    return alert.model_copy(
        update={
            "status": "acknowledged",
            "acknowledged_by": admin.username,
            "acknowledged_at": to_display(now, seconds=False),
        }
    )


def unack_alert(
    session: Session, admin: User, key: str, request: Request | None = None
) -> None:
    ack = session.get(AdminAlertAck, key)
    if ack is None:
        return  # 幂等：没有确认记录也返回成功
    before = {"acknowledged_by": ack.acknowledged_by, "note": ack.note}
    session.delete(ack)
    audit_service.record(
        session,
        action="alert.unack",
        request=request,
        actor=admin,
        target_type="alert",
        target_id=key,
        before=before,
    )
    session.commit()


def export_audit(
    session: Session,
    admin: User,
    q: str | None,
    result: str,
    request: Request | None = None,
) -> tuple[str, int, int]:
    text, count, total = admin_audit_export.build_csv(session, q, result)
    audit_service.record(
        session,
        action="audit.export",
        request=request,
        actor=admin,
        target_type="audit",
        target_label="审计导出",
        after={"rows": count, "total": total, "q": q, "result": result},
    )
    session.commit()
    return text, count, total
