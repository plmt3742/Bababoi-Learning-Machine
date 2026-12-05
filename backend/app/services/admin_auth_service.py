"""管理员登录/登出（ADM-002）。学生登录仍在 auth_service，不混用：
管理员要查角色、写审计、签发更短的 token，走独立函数比在 login() 里加分支清楚。
"""
from __future__ import annotations

import logging

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import ApiError, ErrorCode
from app.core.rate_limit import SlidingWindowLimiter
from app.core.security import hash_password, verify_password
from app.db.base import utcnow
from app.models import User
from app.services import audit_service, auth_service
from app.utils.client_ip import client_ip

logger = logging.getLogger(__name__)

# 管理端登录两层限流，与学生登录对称：
# 账号桶（5/60s）防针对某个管理员名的爆破；IP 桶（20/900s）限出口的总成本。
# 只按 IP 的话，针对 admin 的爆破上限就是 20 次/15 分钟；加上账号桶后
# 5 次/分钟即锁，严格 3 倍以上。管理端单人低频，被恶意锁 60 秒可接受。
admin_account_limiter = SlidingWindowLimiter(
    f"{settings.login_rate_limit}/{settings.login_rate_window_s} seconds",
    code=ErrorCode.AUTH_RATE_LIMITED,
    message="登录失败次数过多，请稍后再试",
)
admin_login_ip_limiter = SlidingWindowLimiter(
    f"{settings.admin_login_ip_rate_limit}/{settings.admin_login_ip_rate_window_s} seconds",
    code=ErrorCode.AUTH_RATE_LIMITED,
    message="登录失败次数过多，请稍后再试",
)
_ACCOUNT_NS = "admin-login-account"
_IP_NS = "admin-login-ip"
# 用户名不存在时也要跑一次 bcrypt，否则管理端同样能靠耗时确认某个用户名是否存在
# （#135 的同款侧信道）。模块级算一次，别放进请求路径。
_ADMIN_DUMMY = hash_password("admin-timing-equalizer")


def admin_login(
    session: Session, request: Request, username: str, password: str
) -> User:
    """凭用户名密码登录管理端；只允许 role=admin。

    失败口径：账号不存在/密码错误统一 401（不泄露账号是否存在）；密码正确但不是
    管理员或已被禁用返回 403。失败计数进管理端自己的账号桶 + IP 桶。
    """
    ip = client_ip(request)
    key = username.strip().casefold()
    admin_account_limiter.check(_ACCOUNT_NS, key)
    admin_login_ip_limiter.check(_IP_NS, ip)
    user = session.scalar(
        select(User).where(User.username_key == username.casefold())
    )

    if user is None:
        verify_password(password, _ADMIN_DUMMY)  # 时间对齐，不判断结果
        admin_account_limiter.record(_ACCOUNT_NS, key)
        admin_login_ip_limiter.record(_IP_NS, ip)
        raise ApiError(
            ErrorCode.AUTH_INVALID_CREDENTIALS, "用户名或密码错误", 401
        )

    if not verify_password(password, user.password_hash):
        admin_account_limiter.record(_ACCOUNT_NS, key)
        admin_login_ip_limiter.record(_IP_NS, ip)
        raise ApiError(
            ErrorCode.AUTH_INVALID_CREDENTIALS, "用户名或密码错误", 401
        )

    # 密码已正确，不记失败——用学生账号试管理端不该拖累管理端自己的桶
    if user.disabled_at is not None:
        raise ApiError(ErrorCode.ACCOUNT_DISABLED, "账号已被禁用", 403)
    if user.role != "admin":
        raise ApiError(ErrorCode.ADMIN_REQUIRED, "需要管理员权限", 403)

    # 与 auth_service.login 不同：reset 放在 403 之后——学生名在管理端输对密码
    # 也不该清掉该名字在管理端的失败计数（密码对本来就不记失败）。
    admin_account_limiter.reset(_ACCOUNT_NS, key)
    user.last_login_at = utcnow()
    audit_service.record(
        session, action="admin.login", request=request, actor=user, result="success"
    )
    session.commit()
    session.refresh(user)
    return user


def admin_logout(session: Session, request: Request, user: User) -> None:
    """登出必须吊销当前账号的 token（11-28 定案，选 B）。

    bump 先独立 commit，审计再 best-effort 另起事务：现有 `except` 会 rollback，
    若把 bump 写在同一个 try 里，审计一失败登出就等于没生效。
    """
    user.token_version = auth_service.bump_token_version(session, user.id)
    session.commit()

    try:
        audit_service.record(
            session, action="admin.logout", request=request, actor=user
        )
        session.commit()
    except Exception:  # noqa: BLE001 - 审计失败不能把登出变成 500，也不能回滚吊销
        session.rollback()
        logger.warning("admin.logout 审计写入失败，已忽略（token 已吊销）", exc_info=True)
