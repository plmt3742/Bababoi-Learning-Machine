"""认证三端点 + JWT + 限流的测试（BE-003 验收项）。

覆盖：注册/重名 409/参数校验 400、登录成败与 401 形状、
过期与伪造 token、未带 token、/auth/me 归属，以及 5 次/分钟/IP 限流。
fixture 在 tests/conftest.py。
"""
from __future__ import annotations

import json
import time
from datetime import timedelta

import jwt as pyjwt
import pytest

from app.core.errors import ApiError, ErrorCode
from app.core.security import PASSWORD_MAX_BYTES, hash_password, verify_password
from app.db.base import utcnow
from app.models import User
from app.services import auth_service
from app.services.auth_service import LoginRateLimiter
from tests.conftest import TEST_SECRET, auth_headers, register_user


def _register(client, username: str = "小明_01", password: str = "p@ssw0rd9") -> dict:
    return register_user(client, username, password)


def test_register_returns_user_and_sets_session_cookie(client) -> None:
    resp = client.post(
        "/api/v1/auth/register",
        json={"username": "小明_01", "password": "p@ssw0rd9"},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert "access_token" not in body and "token_type" not in body
    assert resp.cookies.get("bababoi_session")
    assert body["user"]["username"] == "小明_01"
    assert body["user"]["email"] is None
    assert "password_hash" not in body["user"]
    assert body["user"]["created_at"]


def test_register_rejects_duplicate_username(client) -> None:
    _register(client, "alice")
    resp = client.post(
        "/api/v1/auth/register", json={"username": "alice", "password": "p@ssw0rd9"}
    )
    assert resp.status_code == 409
    assert resp.json()["detail"]["code"] == str(ErrorCode.USERNAME_TAKEN)


def test_register_rejects_bad_username_and_short_password(client) -> None:
    for username in ("ab", "含空格 名", "bad!name", "a" * 33):
        resp = client.post(
            "/api/v1/auth/register", json={"username": username, "password": "p@ssw0rd9"}
        )
        assert resp.status_code == 400, username
        assert resp.json()["detail"]["code"] == str(ErrorCode.VALIDATION_ERROR)

    resp = client.post(
        "/api/v1/auth/register", json={"username": "alice", "password": "short7!"}
    )
    assert resp.status_code == 400


def test_register_rejects_over_bcrypt_byte_limit(client) -> None:
    # 24 个中文字符 = 72 字节，再长一位 bcrypt 就会静默截断
    ok = "好" * (PASSWORD_MAX_BYTES // 3)
    too_long = ok + "好"
    assert client.post(
        "/api/v1/auth/register", json={"username": "alice", "password": ok}
    ).status_code == 200
    assert (
        client.post(
            "/api/v1/auth/register", json={"username": "bob", "password": too_long}
        ).status_code
        == 400
    )


def test_login_success_then_me(client) -> None:
    _register(client, "小明_01")
    resp = client.post(
        "/api/v1/auth/login", json={"username": "小明_01", "password": "p@ssw0rd9"}
    )
    assert resp.status_code == 200
    token = resp.cookies.get("bababoi_session")

    me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["username"] == "小明_01"


def test_login_wrong_password_and_unknown_user_same_error(client) -> None:
    _register(client, "alice")
    for payload in (
        {"username": "alice", "password": "wrong-pass-1"},
        {"username": "ghost", "password": "p@ssw0rd9"},
    ):
        resp = client.post("/api/v1/auth/login", json=payload)
        assert resp.status_code == 401
        assert resp.json()["detail"]["code"] == str(ErrorCode.AUTH_INVALID_CREDENTIALS)


def test_me_requires_token(client) -> None:
    resp = client.get("/api/v1/auth/me")
    assert resp.status_code == 401
    assert resp.json()["detail"]["code"] == str(ErrorCode.AUTH_INVALID_CREDENTIALS)


def test_expired_token_returns_dedicated_code(client) -> None:
    expired = pyjwt.encode(
        {
            "sub": "1",
            "iat": utcnow() - timedelta(days=2),
            "exp": utcnow() - timedelta(days=1),
        },
        TEST_SECRET,
        algorithm="HS256",
    )
    resp = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {expired}"})
    assert resp.status_code == 401
    assert resp.json()["detail"]["code"] == str(ErrorCode.AUTH_TOKEN_EXPIRED)


def test_forged_token_rejected(client) -> None:
    forged = pyjwt.encode(
        {"sub": "1", "exp": utcnow() + timedelta(days=1)},
        "a-wrong-secret-but-long-enough-0123456789abcdef",
        algorithm="HS256",
    )
    resp = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {forged}"})
    assert resp.status_code == 401
    assert resp.json()["detail"]["code"] == str(ErrorCode.AUTH_INVALID_CREDENTIALS)


def test_users_are_isolated_from_each_other(client) -> None:
    """US-6：每个 token 只能拿到自己的资料（05 §9.4 越权防线的基础）。"""
    first = _register(client, "alice")
    second = _register(client, "bob")
    assert first["user"]["id"] != second["user"]["id"]

    me = client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {second['access_token']}"},
    )
    assert me.json()["id"] == second["user"]["id"]
    assert me.json()["username"] == "bob"


def test_login_rate_limit_after_five_failures(client) -> None:
    _register(client, "alice")
    for _ in range(5):
        resp = client.post(
            "/api/v1/auth/login", json={"username": "alice", "password": "wrong-pass-1"}
        )
        assert resp.status_code == 401

    # 窗口内第 6 次：哪怕密码正确也拒绝（防爆破）
    limited = client.post(
        "/api/v1/auth/login", json={"username": "alice", "password": "p@ssw0rd9"}
    )
    assert limited.status_code == 429
    assert limited.json()["detail"]["code"] == str(ErrorCode.AUTH_RATE_LIMITED)
    # 429 必须带 Retry-After（CORS 已 expose；前端据此显示冷却）
    retry_after = limited.headers.get("Retry-After")
    assert retry_after is not None and retry_after.isdigit()
    assert 1 <= int(retry_after) <= 60


def test_rate_limit_counts_ips_independently() -> None:
    """IP 桶按 IP 隔离：一个出口打满不影响另一个（账号桶用不同用户名避开）。"""
    limiter = LoginRateLimiter(limit=5, window_s=60, ip_limit=2, ip_window_s=60)
    limiter.record_failure("1.1.1.1", "alice")
    limiter.record_failure("1.1.1.1", "bob")
    with pytest.raises(ApiError) as exc:
        limiter.check("1.1.1.1", "carol")  # IP 桶满，未登录过的新用户名也被挡
    assert exc.value.code == ErrorCode.AUTH_RATE_LIMITED

    limiter.check("2.2.2.2", "carol")  # 不抛，即另一个出口未受影响


def test_rate_limit_window_expires() -> None:
    """滑动窗口滑过之后重新放行（计数与过期清理由 limits 负责）。"""
    limiter = LoginRateLimiter(limit=1, window_s=1, ip_limit=100, ip_window_s=3600)
    limiter.record_failure("198.51.100.7", "alice")
    with pytest.raises(ApiError) as excinfo:
        limiter.check("198.51.100.7", "alice")
    assert excinfo.value.code == ErrorCode.AUTH_RATE_LIMITED

    time.sleep(1.05)
    limiter.check("198.51.100.7", "alice")  # 窗口滑过，不抛


def test_limit_identifiers_have_business_namespace(client, monkeypatch) -> None:
    """登录/注册的桶要带业务前缀：两个限流器配成同一额度时，
    Redis 多实例共用存储也不会串桶。"""
    from app.core.rate_limit import SlidingWindowLimiter

    seen: list[tuple[str, tuple[str, ...]]] = []
    for method in ("check", "record", "hit"):
        original = getattr(SlidingWindowLimiter, method)

        def make_spy(name, orig):
            def spy(self, *identifiers):
                seen.append((name, identifiers))
                return orig(self, *identifiers)

            return spy

        monkeypatch.setattr(SlidingWindowLimiter, method, make_spy(method, original))

    data = _register(client, "namespace_01")
    client.post(
        "/api/v1/auth/login", json={"username": "namespace_01", "password": "wrong-pass-1"}
    )
    client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "wrong-pass-1", "new_password": "new-p@ssw0rd9"},
        headers=auth_headers(data["access_token"]),
    )

    namespaced = {(method, identifiers[0]) for method, identifiers in seen if identifiers}
    assert ("hit", "register") in namespaced, "注册要带 register 前缀"
    assert ("check", "login-account") in namespaced, "登录账号桶要带 login-account 前缀"
    assert ("check", "login-ip") in namespaced, "登录 IP 桶要带 login-ip 前缀"
    assert ("record", "login-account") in namespaced, "登录失败账号计数要带命名空间"
    assert ("record", "login-ip") in namespaced, "登录失败 IP 计数要带命名空间"
    assert ("check", "change-password") in namespaced, "改密要带 change-password 前缀"
    assert ("record", "change-password") in namespaced, "改密失败计数也要带 change-password 前缀"


def test_rate_limit_config_rejects_non_positive(monkeypatch) -> None:
    """limits.parse 对 0 静默放过（0 窗口变 1 秒、0 额度永远 429），启动期要自己拒。"""
    from app.core import rate_limit
    from app.core.config import settings

    monkeypatch.setattr(settings, "register_rate_limit", 0)
    with pytest.raises(ValueError, match="REGISTER_RATE_LIMIT"):
        rate_limit.validate_rate_limit_config()

    monkeypatch.setattr(settings, "register_rate_limit", 30)
    monkeypatch.setattr(settings, "login_rate_window_s", 0)
    with pytest.raises(ValueError, match="LOGIN_RATE_LIMIT"):
        rate_limit.validate_rate_limit_config()


def test_password_is_hashed_not_stored_plaintext(client, db) -> None:
    _register(client, "alice")
    with db() as s:
        user = s.query(User).filter(User.username == "alice").one()
    assert user.password_hash.startswith("$2")
    assert "p@ssw0rd9" != user.password_hash
    # 散列验证能通过，登录链路用的就是库里这份值
    assert verify_password("p@ssw0rd9", user.password_hash)


def test_register_is_rate_limited_per_ip(client, monkeypatch) -> None:
    """注册按 IP 限额：反复注册是"换号绕过按用户额度"的入口。"""
    from limits import parse

    from app.services.auth_service import register_limiter

    # 默认 30/小时是为了容纳实验室同 NAT 的全班注册；这里把额度压小来测判据
    monkeypatch.setattr(register_limiter, "item", parse("2/hour"))
    for index in range(2):
        resp = client.post(
            "/api/v1/auth/register",
            json={"username": f"ratelimit_{index}", "password": "p@ssw0rd9"},
        )
        assert resp.status_code == 200, resp.text

    blocked = client.post(
        "/api/v1/auth/register",
        json={"username": "ratelimit_2", "password": "p@ssw0rd9"},
    )
    assert blocked.status_code == 429, blocked.text
    assert blocked.json()["detail"]["code"] == str(ErrorCode.AUTH_RATE_LIMITED)


def test_duplicate_username_does_not_consume_register_quota(client, monkeypatch) -> None:
    """重名 409 不扣额度：同 NAT 下一个人打错用户名，不该吃掉全班的名额。"""
    from limits import parse

    from app.services.auth_service import register_limiter

    monkeypatch.setattr(register_limiter, "item", parse("2/hour"))
    payload = {"username": "alice", "password": "p@ssw0rd9"}
    assert client.post("/api/v1/auth/register", json=payload).status_code == 200

    for _ in range(2):
        dup = client.post("/api/v1/auth/register", json=payload)
        assert dup.status_code == 409, dup.text

    # 还剩一个名额：若重名也计数，这里已经被 429 挡住了
    rest = client.post(
        "/api/v1/auth/register",
        json={"username": "bob", "password": "p@ssw0rd9"},
    )
    assert rest.status_code == 200, rest.text

    blocked = client.post(
        "/api/v1/auth/register",
        json={"username": "carol", "password": "p@ssw0rd9"},
    )
    assert blocked.status_code == 429, blocked.text


def test_duplicate_username_probe_is_rate_limited(client) -> None:
    """重名 409 不扣注册额度，但探测本身要限速：第 21 次重复住 → 429。"""
    payload = {"username": "probe_target", "password": "p@ssw0rd9"}
    assert client.post("/api/v1/auth/register", json=payload).status_code == 200

    for _ in range(20):
        dup = client.post("/api/v1/auth/register", json=payload)
        assert dup.status_code == 409, dup.text

    blocked = client.post("/api/v1/auth/register", json=payload)
    assert blocked.status_code == 429, blocked.text
    assert blocked.json()["detail"]["code"] == str(ErrorCode.AUTH_RATE_LIMITED)


def test_successful_login_does_not_clear_victim_bucket() -> None:
    """#134 核心：攻击者用自己的账号登录成功，不能清掉受害者的失败计数。"""
    limiter = LoginRateLimiter(limit=2, window_s=60, ip_limit=1000, ip_window_s=3600)
    limiter.record_failure("1.1.1.1", "victim")
    limiter.record_failure("1.1.1.1", "victim")
    limiter.reset("1.1.1.1", "attacker")
    with pytest.raises(ApiError) as exc:
        limiter.check("1.1.1.1", "victim")
    assert exc.value.code == ErrorCode.AUTH_RATE_LIMITED


def test_ip_bucket_survives_any_reset() -> None:
    """#134 另一半：IP 桶不能被任何一次成功登录清零。"""
    limiter = LoginRateLimiter(limit=100, window_s=60, ip_limit=2, ip_window_s=3600)
    limiter.record_failure("2.2.2.2", "a")
    limiter.record_failure("2.2.2.2", "b")
    limiter.reset("2.2.2.2", "a")
    with pytest.raises(ApiError) as exc:
        limiter.check("2.2.2.2", "c")
    assert exc.value.code == ErrorCode.AUTH_RATE_LIMITED


def test_account_bucket_is_case_insensitive() -> None:
    """账号键 casefold：MySQL 默认 _ci，大小写变体不能各拿一份额度。"""
    limiter = LoginRateLimiter(limit=1, window_s=60, ip_limit=1000, ip_window_s=3600)
    limiter.record_failure("3.3.3.3", "Alice")
    with pytest.raises(ApiError):
        limiter.check("3.3.3.3", "aLiCe")
    limiter.check("3.3.3.3", "bob")  # 别的账号不受影响


def test_reset_only_clears_own_account() -> None:
    """清零只清自己那一格。"""
    limiter = LoginRateLimiter(limit=1, window_s=60, ip_limit=1000, ip_window_s=3600)
    limiter.record_failure("4.4.4.4", "me")
    limiter.record_failure("4.4.4.4", "other")
    limiter.reset("4.4.4.4", "me")
    limiter.check("4.4.4.4", "me")
    with pytest.raises(ApiError):
        limiter.check("4.4.4.4", "other")


def test_ip_budget_not_below_class_nat_need() -> None:
    """30 人同出口各错 3 次约 90；额度低于这个数，一个班能把全班锁掉。"""
    from app.core.config import settings

    assert settings.login_ip_rate_limit >= 90


def test_attacker_success_keeps_victim_locked_via_api(client) -> None:
    """账号桶经真实 login() 接线生效：攻击者自己成功登录，受害者仍被锁。

    不是 #134 的原始复现——账号桶第 2 轮就会锁，变异（reset 连 IP 桶一起清）
    这条照样绿；IP 桶的横向复现见 test_horizontal_stuffing_blocked_via_api。
    """
    victim = _register(client, "api_victim")["user"]["username"]
    attacker = _register(client, "api_attacker")["user"]["username"]
    codes = []
    for _ in range(6):
        for _ in range(4):
            codes.append(
                client.post(
                    "/api/v1/auth/login",
                    json={"username": victim, "password": "wrong-pass"},
                ).status_code
            )
        codes.append(
            client.post(
                "/api/v1/auth/login",
                json={"username": attacker, "password": "p@ssw0rd9"},
            ).status_code
        )
    assert 429 in codes, f"24 次错误密码全程未限流（成功登录清零了计数）：{codes}"


def test_horizontal_stuffing_blocked_via_api(client, monkeypatch) -> None:
    """IP 桶经真实 login() 接线生效：同 IP 换用户名，中间一次成功登录不清 IP 桶。

    把 IP 桶压到 3/60：两个不同用户名各错 1 次 → 攻击者自己成功登录（只清账号桶）
    → 第三个用户名再错 1 次记满 IP 桶 → 第四个用户名 429。变异（reset 连 IP 桶
    一起清、login 不记 IP 桶）都会让这条红。
    """
    from limits import parse

    from app.services.auth_service import login_limiter

    monkeypatch.setattr(login_limiter._per_ip, "item", parse("3/60 seconds"))
    _register(client, "h_attacker")
    for name in ("h_ghost_a", "h_ghost_b"):
        resp = client.post(
            "/api/v1/auth/login", json={"username": name, "password": "bad-pass"}
        )
        assert resp.status_code == 401, resp.text
    assert (
        client.post(
            "/api/v1/auth/login",
            json={"username": "h_attacker", "password": "p@ssw0rd9"},
        ).status_code
        == 200
    )
    assert (
        client.post(
            "/api/v1/auth/login",
            json={"username": "h_ghost_c", "password": "bad-pass"},
        ).status_code
        == 401
    )
    blocked = client.post(
        "/api/v1/auth/login", json={"username": "h_ghost_d", "password": "bad-pass"}
    )
    assert blocked.status_code == 429, blocked.text
    assert blocked.json()["detail"]["code"] == str(ErrorCode.AUTH_RATE_LIMITED)


def test_login_unknown_user_still_runs_bcrypt(client, monkeypatch) -> None:
    """学生端 #135：未知用户名也要跑一次 dummy bcrypt（spy 计数，不靠计时）。"""
    from app.services import auth_service

    calls: list[str] = []
    original = auth_service.verify_password

    def spy(raw: str, hashed: str) -> bool:
        calls.append(hashed)
        return original(raw, hashed)

    monkeypatch.setattr(auth_service, "verify_password", spy)
    resp = client.post(
        "/api/v1/auth/login",
        json={"username": "ghost_student_probe", "password": "wrong-pass"},
    )
    assert resp.status_code == 401
    assert calls == [auth_service._DUMMY_HASH]


def _post_raw_json(client, path: str, payload: dict):
    """json.dumps 默认 ensure_ascii=True，才能把 chr(0xD800) 作为转义序列发出去。"""
    return client.post(
        path,
        content=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
    )


def test_login_rejects_unpaired_surrogate_username(client) -> None:
    """#156 / ARTEX #23：Pydantic 放行孤立 surrogate，数据库绑定时才 500。"""
    resp = _post_raw_json(
        client, "/api/v1/auth/login", {"username": chr(0xD800), "password": "x"}
    )
    assert resp.status_code == 400
    assert resp.json()["detail"]["code"] == str(ErrorCode.VALIDATION_ERROR)


def test_admin_login_rejects_unpaired_surrogate_username(client) -> None:
    resp = _post_raw_json(
        client, "/api/v1/admin/auth/login", {"username": chr(0xD800), "password": "x"}
    )
    assert resp.status_code == 400
    assert resp.json()["detail"]["code"] == str(ErrorCode.VALIDATION_ERROR)


def test_password_reset_rejects_unpaired_surrogate_username(client) -> None:
    """三个 surrogate 能过 min_length=3，必须在 schema 边界拒绝。"""
    resp = _post_raw_json(
        client,
        "/api/v1/auth/password-reset-requests",
        {"username": chr(0xD800) * 3},
    )
    assert resp.status_code == 400
    assert resp.json()["detail"]["code"] == str(ErrorCode.VALIDATION_ERROR)


def test_concurrent_password_change_gets_conflict(client, db) -> None:
    """两个请求都通过旧密码校验时，CAS 只让一个写成功（#156 / ARTEX #28）。"""
    body = register_user(client, "race_user_01", "old-pass-1")
    user_id = body["user"]["id"]

    stale = db()
    stale_user = stale.get(User, user_id)
    assert stale_user is not None

    winner = db()
    winner_user = winner.get(User, user_id)
    winner_user.password_hash = hash_password("new-pass-1")
    winner.commit()
    winner.close()

    with pytest.raises(ApiError) as exc:
        auth_service.change_password(stale, stale_user, "old-pass-1", "another-pass-1")
    assert exc.value.code == ErrorCode.PASSWORD_CHANGE_CONFLICT
    stale.close()

    # 并发赢家的新口令仍然有效，输家没有把它覆盖掉
    resp = client.post(
        "/api/v1/auth/login",
        json={"username": "race_user_01", "password": "new-pass-1"},
    )
    assert resp.status_code == 200, resp.text


def test_surrogate_password_is_401_not_500(client) -> None:
    """password 面已安全：UnicodeEncodeError 是 ValueError 子类，verify_password 会吞掉。

    #23 只需要给 username 加严格校验；不要顺手把 password 也改成 400/500。
    """
    _register(client, "sur_pw_user")
    for path in ("/api/v1/auth/login", "/api/v1/admin/auth/login"):
        resp = _post_raw_json(
            client, path, {"username": "sur_pw_user", "password": chr(0xD800)}
        )
        assert resp.status_code == 401, (path, resp.text)
