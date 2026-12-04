"""注册/登录/改密业务（05 §6.3）：查重、验密、失败限流、更新 last_login_at、会话版本吊销。

限流计数交给 `core/rate_limit`（limits 的 MovingWindow）。默认进程内存存储，
只对单实例成立；多实例时把 `RATE_LIMIT_STORAGE_URL` 换成 redis:// 即可。
"""
from __future__ import annotations

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import ApiError, ErrorCode
from app.core.rate_limit import SlidingWindowLimiter
from app.core.security import hash_password, verify_password
from app.db.base import utcnow
from app.models import PasswordResetRequest, User
from app.schemas.auth import RegisterRequest


class LoginRateLimiter:
    """登录失败两层限流：账号维度（主防线）+ IP 维度（限总成本）。

    为什么不能只按 IP：一次成功登录就把整个 IP 的失败清零，攻击者用自己的
    账号登录一次即可无限撞库（#134）。

    为什么不能只按账号（简单双键）：换一个用户名就是全新的额度，横向撞库
    反而比原来快几十倍。所以账号桶管"单个受害者"，IP 桶管"这个出口总共
    错多少次"，二者缺一不可。
    """

    def __init__(self, limit: int, window_s: int, ip_limit: int, ip_window_s: int) -> None:
        self._per_account = SlidingWindowLimiter(
            f"{limit}/{window_s} seconds",
            code=ErrorCode.AUTH_RATE_LIMITED,
            message="登录失败次数过多，请稍后再试",
        )
        self._per_ip = SlidingWindowLimiter(
            f"{ip_limit}/{ip_window_s} seconds",
            code=ErrorCode.AUTH_RATE_LIMITED,
            message="登录失败次数过多，请稍后再试",
        )

    @staticmethod
    def _account_key(username: str) -> str:
        # 归一化大小写：users.username 的唯一索引没指定 collation，MySQL 8 默认
        # _ci —— Alice / alice / ALICE 是同一行；不归一化的话账号桶会被大小写
        # 变体放大数倍。SQLite 区分大小写，本地测不出来。
        return username.strip().casefold()

    def check(self, ip: str, username: str) -> None:
        self._per_account.check("login-account", self._account_key(username))
        self._per_ip.check("login-ip", ip)

    def record_failure(self, ip: str, username: str) -> None:
        self._per_account.record("login-account", self._account_key(username))
        self._per_ip.record("login-ip", ip)

    def reset(self, _ip: str, username: str) -> None:
        """只有账号桶会被清，IP 桶不清（#134）。"""
        # 只清自己那一格。清 IP 桶 = 又回到"用自己的账号给攻击者开路"（#134）
        self._per_account.reset("login-account", self._account_key(username))

    def clear(self) -> None:
        """清空全部计数；测试复位用。"""
        self._per_account.clear()
        self._per_ip.clear()


# 模块级实例：进程内共享；测试里 clear() 复位
login_limiter = LoginRateLimiter(
    settings.login_rate_limit,
    settings.login_rate_window_s,
    settings.login_ip_rate_limit,
    settings.login_ip_rate_window_s,
)
# 注册按 IP 限额（反复注册可以绕过"按用户"的 AI 额度，必须单独挡）
register_limiter = SlidingWindowLimiter(
    f"{settings.register_rate_limit}/{settings.register_rate_window_s} seconds",
    code=ErrorCode.AUTH_RATE_LIMITED,
    message="注册过于频繁，请稍后再试",
)
# 改密按账号限流（不需要 IP：请求已经带登录态）；只数失败，成功会清零。
# 独立建、不复用 LoginRateLimiter：标识符带 change-password 命名空间。
change_password_limiter = SlidingWindowLimiter(
    "5/60 seconds",
    code=ErrorCode.AUTH_RATE_LIMITED,
    message="改密尝试次数过多，请稍后再试",
)
# 重名探测单独限速：409 不扣注册额度（05 §6.3 的语义要保留），但也不能无限试探。
# 20/小时/IP：正常打错用户名重试够用，批量枚举会被挡。
register_probe_limiter = SlidingWindowLimiter(
    "20/3600 seconds",
    code=ErrorCode.AUTH_RATE_LIMITED,
    message="请求过于频繁，请稍后再试",
)


def register(session: Session, data: RegisterRequest, ip: str) -> User:
    exists = session.scalar(
        select(User).where(User.username_key == data.username.casefold())
    )
    if exists is not None:
        # 重名不扣注册额度，但要单独记账：否则 409 与 200 可区分又无限速，
        # 注册接口就成了零成本用户名枚举器。
        register_probe_limiter.hit("register-probe", ip)
        raise ApiError(
            ErrorCode.USERNAME_TAKEN, "用户名已被占用（用户名不区分大小写）", 409
        )

    # 扣额度放在重名检查之后：实验室全班共用一个出口 IP，
    # 一个人把用户名打错重试几次，不该吃掉全班的名额。
    # 标识符带业务命名空间，别和登录失败共用一个桶（见 LoginRateLimiter）
    register_limiter.hit("register", ip)
    user = User(
        username=data.username,
        email=data.email,
        password_hash=hash_password(data.password),
    )
    session.add(user)
    session.commit()
    session.refresh(user)
    return user


# 模块级：用户名不存在时也要跑一次 bcrypt，否则 6ms vs 197ms 直接暴露
# "这个用户名存在"（#135）。放函数里会让每次登录多付一次 hash 的时间。
_DUMMY_HASH = hash_password("timing-equalizer-not-a-real-password")


def login(session: Session, ip: str, username: str, password: str) -> User:
    login_limiter.check(ip, username)
    user = session.scalar(
        select(User).where(User.username_key == username.casefold())
    )

    # 用户不存在和密码错误返回同一个错误，耗时也要对齐（#135）
    if user is None:
        verify_password(password, _DUMMY_HASH)  # 只为对齐耗时，不判断结果
        login_limiter.record_failure(ip, username)
        raise ApiError(
            ErrorCode.AUTH_INVALID_CREDENTIALS, "用户名或密码错误", 401
        )

    if not verify_password(password, user.password_hash):
        login_limiter.record_failure(ip, username)
        raise ApiError(
            ErrorCode.AUTH_INVALID_CREDENTIALS, "用户名或密码错误", 401
        )

    login_limiter.reset(ip, user.username)  # 用库里的写法，语义更准
    if user.disabled_at is not None:
        # ADM-009：被禁用的账号密码正确也不发 token；前端按 code 提示联系管理员
        raise ApiError(ErrorCode.ACCOUNT_DISABLED, "账号已被禁用", 403)
    expires_at = user.temp_password_expires_at
    if expires_at is not None and expires_at < utcnow():
        # BE-030：24h 过期后连正确密码也不发 token，必须重新提交申请（28 §5.2）
        raise ApiError(
            ErrorCode.TEMP_PASSWORD_EXPIRED, "临时密码已过期，请重新提交密码申请", 403
        )
    user.last_login_at = utcnow()
    # 登录**不动** token_version：手机拍题 + 电脑做题是学生的真实形态，
    # 登录就 +1 会让两台设备互相踢下线（定案单 2026-11-21 §3）。
    session.commit()
    session.refresh(user)
    return user


def bump_token_version(session: Session, user_id: int) -> int:
    """把版本 +1 并返回新值（BE-028），调用方负责 commit。

    必须用 `FOR UPDATE`（当前读）：MySQL RR 隔离级别下，本事务在 `login()` /
    `get_current_user()` 里已经建立了一致性快照，普通 SELECT 会读回**旧版本**，
    于是签出去的 token 版本落后、下一次请求立刻 401；SQLite 会忽略该子句（本来就有写锁）。

    现在只有"全踢"动作（改密、未来的管理员强制下线）调用它——登录/登出都不能 +1。
    """
    current = session.scalar(
        select(User.token_version).where(User.id == user_id).with_for_update()
    )
    new = (current or 0) + 1
    session.execute(update(User).where(User.id == user_id).values(token_version=new))
    return new


def change_password(
    session: Session, user: User, current_password: str, new_password: str
) -> None:
    """改密（BE-029）：验旧密码 → 写新散列 → 版本 +1 让所有设备重新登录。"""
    key = f"user:{user.id}"
    change_password_limiter.check("change-password", key)

    if not verify_password(current_password, user.password_hash):
        change_password_limiter.record("change-password", key)
        raise ApiError(ErrorCode.AUTH_INVALID_CREDENTIALS, "当前密码不正确", 401)
    if current_password == new_password:
        raise ApiError(ErrorCode.VALIDATION_ERROR, "新密码不能与当前密码相同", 400)

    # 并发改密用 CAS：两个请求都通过旧密码校验时，只有旧散列仍是读到的那个
    # 才能写成功；输的一方拿到 409，而不是静默 last-write-wins（#156）。
    expected_hash = user.password_hash
    result = session.execute(
        update(User)
        .where(User.id == user.id, User.password_hash == expected_hash)
        .values(
            password_hash=hash_password(new_password),
            # BE-030：改密成功即解除强制改密；临时密码过期时间一并清掉，
            # 否则门禁已放开但登录还会拿旧的 24h 期限做判断。
            must_change_password=False,
            temp_password_expires_at=None,
        )
    )
    if result.rowcount != 1:
        session.rollback()
        raise ApiError(
            ErrorCode.PASSWORD_CHANGE_CONFLICT,
            "密码已被其他请求修改，请重新登录后再试",
            409,
        )

    # BE-030：回写申请已兑现（与清标记同一事务），管理端据此判断「临时密码是否被用过」
    session.execute(
        update(PasswordResetRequest)
        .where(
            PasswordResetRequest.user_id == user.id,
            PasswordResetRequest.status == "approved",
            PasswordResetRequest.used_at.is_(None),
        )
        .values(used_at=utcnow())
    )
    user.token_version = bump_token_version(session, user.id)
    session.commit()
    session.refresh(user)
    change_password_limiter.reset("change-password", key)
