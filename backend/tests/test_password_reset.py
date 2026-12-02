"""BE-030：线上密码申请 + 管理员审批 + 临时密码 + 过期门禁。

重点盯三件事：
- 提交端不暴露账号是否存在（固定 202、未命中不建单、重复幂等）；
- 审批状态机靠条件 UPDATE，重复/越状态操作一律 409；
- 临时密码 24h 过期后登录与业务接口拒绝，/auth/me、/auth/logout 仍放行。
"""
from __future__ import annotations

from datetime import timedelta

import pytest
from sqlalchemy import create_engine, select, text
from sqlalchemy.exc import IntegrityError

from app.db.base import Base, utcnow
from app.models import AdminAuditLog, PasswordResetRequest, User
from tests.conftest import admin_headers, auth_headers, register_user

SUBMIT = "/api/v1/auth/password-reset-requests"
ADMIN_REQUESTS = "/api/v1/admin/password-requests"


def _submit(client, username: str, **extra):
    return client.post(
        SUBMIT, json={"username": username, "reason": "忘记密码", **extra}
    )


def _only_request(db) -> PasswordResetRequest:
    session = db()
    try:
        return session.scalars(select(PasswordResetRequest)).one()
    finally:
        session.close()


def _user(db, username: str) -> User:
    session = db()
    try:
        return session.scalar(select(User).where(User.username == username))
    finally:
        session.close()


def _approve(client, headers, request_id: int, **payload):
    body = {"reason": "已核验身份", "verified": True, "delivery_channel": "wechat"}
    body.update(payload)
    return client.post(f"{ADMIN_REQUESTS}/{request_id}/approve", json=body, headers=headers)


# --- 提交端 -----------------------------------------------------------------


def test_submit_unknown_user_is_202_and_stores_nothing(client, db):
    resp = _submit(client, "no_such_student")
    assert resp.status_code == 202
    assert resp.json() == {"message": "如果账号存在，申请已提交"}
    session = db()
    try:
        assert session.scalar(select(PasswordResetRequest)) is None
    finally:
        session.close()


def test_submit_creates_pending_and_duplicate_is_idempotent(client, db):
    register_user(client, username="stu01")
    assert _submit(client, "stu01").status_code == 202
    assert _submit(client, "stu01").status_code == 202

    session = db()
    try:
        rows = session.scalars(select(PasswordResetRequest)).all()
        assert len(rows) == 1
        assert rows[0].status == "pending"
        assert rows[0].username == "stu01"
        assert rows[0].reason == "忘记密码"
    finally:
        session.close()


def test_submit_is_rate_limited_per_username(client, db):
    # 用户名桶按「任何输入」计数（含不存在的用户名），否则限流就是枚举器
    for _ in range(5):
        assert _submit(client, "ghost_same").status_code == 202
    blocked = _submit(client, "ghost_same")
    assert blocked.status_code == 429
    assert blocked.json()["detail"]["code"] == "AUTH_RATE_LIMITED"


def test_submit_is_rate_limited_per_ip(client, db):
    for i in range(30):
        assert _submit(client, f"ghost_{i}").status_code == 202
    blocked = _submit(client, "ghost_last")
    assert blocked.status_code == 429


def test_duplicate_pending_does_not_consume_quota(client, db):
    """已有 pending 时重复提交是幂等 202，且不该吃掉用户名额度（连点不误导）。"""
    from sqlalchemy import func

    register_user(client, username="stu_dup")
    assert _submit(client, "stu_dup").status_code == 202
    for _ in range(10):
        assert _submit(client, "stu_dup").status_code == 202
    session = db()
    try:
        assert session.scalar(select(func.count()).select_from(PasswordResetRequest)) == 1
    finally:
        session.close()


def test_duplicate_pending_still_counts_against_ip_quota(client, db):
    """用户名额度不记，但 IP 桶必须计数：否则已知 pending 账号可被单 IP 无限重放。"""
    register_user(client, username="stu_dup_ip")
    assert _submit(client, "stu_dup_ip").status_code == 202
    for _ in range(29):
        assert _submit(client, "stu_dup_ip").status_code == 202
    blocked = _submit(client, "stu_dup_ip")
    assert blocked.status_code == 429
    assert blocked.json()["detail"]["code"] == "AUTH_RATE_LIMITED"


def test_submit_trims_username_whitespace(client, db):
    register_user(client, username="stu_trim")
    assert _submit(client, "  stu_trim  ").status_code == 202
    session = db()
    try:
        row = session.scalars(select(PasswordResetRequest)).one()
        assert row.username == "stu_trim"
    finally:
        session.close()


def test_pending_unique_index_blocks_concurrent_insert(tmp_path):
    """模型声明的部分唯一索引：并发重复提交由 DB 兜底，不靠先查后插。"""
    engine = create_engine(f"sqlite:///{(tmp_path / 'uq.db').as_posix()}")
    Base.metadata.create_all(engine)
    with engine.begin() as conn:
        conn.execute(text(
            "INSERT INTO password_reset_requests "
            "(user_id, username, reason, status, ip, user_agent, created_at) "
            "VALUES (1, 'stu', 'r', 'pending', '', '', '2026-12-01 00:00:00')"
        ))
        with pytest.raises(IntegrityError):
            conn.execute(text(
                "INSERT INTO password_reset_requests "
                "(user_id, username, reason, status, ip, user_agent, created_at) "
                "VALUES (1, 'stu', 'r', 'pending', '', '', '2026-12-01 00:00:00')"
            ))
    engine.dispose()


# --- 审批通过 ---------------------------------------------------------------


def test_approve_issues_temp_password_and_forces_change(client, db):
    student = register_user(client, username="stu03")
    old_token = student["access_token"]
    _submit(client, "stu03")
    row = _only_request(db)
    headers = admin_headers(client, db)

    resp = _approve(client, headers, row.id)
    assert resp.status_code == 200, resp.text
    assert resp.headers.get("cache-control") == "no-store"
    body = resp.json()
    assert body["request"]["status"] == "approved"
    assert body["must_change_password"] is True
    assert len(body["temporary_password"]) == 12
    assert all(
        c in "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789"
        for c in body["temporary_password"]
    )
    assert body["audit_id"] > 0

    user = _user(db, "stu03")
    assert user.must_change_password is True
    assert user.token_version == 1
    assert user.temp_password_expires_at is not None
    assert timedelta(hours=23) < user.temp_password_expires_at - utcnow() <= timedelta(hours=24)

    # 旧会话立刻失效；临时密码可以登录且带 must_change_password
    assert client.get("/api/v1/auth/me", headers=auth_headers(old_token)).status_code == 401
    login = client.post(
        "/api/v1/auth/login",
        json={"username": "stu03", "password": body["temporary_password"]},
    )
    assert login.status_code == 200
    assert login.json()["must_change_password"] is True

    # 临时密码登录后被门禁挡住业务接口，但 /auth/me 与 /auth/logout 放行
    temp_token = login.json()["access_token"]
    assert client.get("/api/v1/questions", headers=auth_headers(temp_token)).status_code == 403
    assert client.get("/api/v1/auth/me", headers=auth_headers(temp_token)).status_code == 200
    assert client.post("/api/v1/auth/logout", headers=auth_headers(temp_token)).status_code == 204

    # 改密：清标记、回写 used_at、版本再 +1
    changed = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": body["temporary_password"], "new_password": "new-pass-123"},
        headers=auth_headers(temp_token),
    )
    assert changed.status_code == 204, changed.text
    user = _user(db, "stu03")
    assert user.must_change_password is False
    assert user.temp_password_expires_at is None
    assert user.token_version == 2
    row = _only_request(db)
    assert row.used_at is not None

    audit = client.get("/api/v1/admin/audit", headers=headers).json()
    assert any(item["action"] == "password_request.approve" for item in audit["items"])

    # 红线：明文临时密码不落审计、不等于库里的 hash
    session = db()
    try:
        approve_audit = session.scalars(
            select(AdminAuditLog).where(AdminAuditLog.action == "password_request.approve")
        ).one()
        assert body["temporary_password"] not in str(approve_audit.after_json)
    finally:
        session.close()
    assert user.password_hash != body["temporary_password"]


def test_approve_requires_verified_flag(client, db):
    register_user(client, username="stu04")
    _submit(client, "stu04")
    row = _only_request(db)
    resp = _approve(client, admin_headers(client, db), row.id, verified=False)
    assert resp.status_code == 400
    assert resp.json()["detail"]["code"] == "VALIDATION_ERROR"


def test_approve_and_reject_reason_min_length_is_4(client, db):
    """契约写 reason >= 4，后端 schema 必须一起挡，不能只靠管理端弹窗。"""
    register_user(client, username="stu_short")
    _submit(client, "stu_short")
    row = _only_request(db)
    headers = admin_headers(client, db)

    short_approve = _approve(client, headers, row.id, reason="ok")
    assert short_approve.status_code == 400
    assert short_approve.json()["detail"]["code"] == "VALIDATION_ERROR"
    short_reject = client.post(
        f"{ADMIN_REQUESTS}/{row.id}/reject", json={"reason": "no"}, headers=headers
    )
    assert short_reject.status_code == 400


def test_approve_rejects_disabled_or_admin_target(client, db):
    register_user(client, username="stu05")
    _submit(client, "stu05")
    row = _only_request(db)
    headers = admin_headers(client, db)
    session = db()
    try:
        user = session.scalar(select(User).where(User.username == "stu05"))
        user.disabled_at = utcnow()
        session.commit()
    finally:
        session.close()
    resp = _approve(client, headers, row.id)
    assert resp.status_code == 409
    assert resp.json()["detail"]["code"] == "RESET_REQUEST_STATE_INVALID"

    # 管理员目标同样拒绝（直接造一条指向 admin 的 pending）
    admin = _user(db, "admin01")
    session = db()
    try:
        session.add(
            PasswordResetRequest(
                user_id=admin.id, username=admin.username, reason="r", status="pending"
            )
        )
        session.commit()
        admin_row_id = session.scalars(
            select(PasswordResetRequest).where(PasswordResetRequest.user_id == admin.id)
        ).one().id
    finally:
        session.close()
    resp = _approve(client, headers, admin_row_id)
    assert resp.status_code == 409


def test_approve_twice_is_409(client, db):
    register_user(client, username="stu06")
    _submit(client, "stu06")
    row = _only_request(db)
    headers = admin_headers(client, db)
    assert _approve(client, headers, row.id).status_code == 200
    again = _approve(client, headers, row.id)
    assert again.status_code == 409
    assert again.json()["detail"]["code"] == "RESET_REQUEST_STATE_INVALID"


def test_audit_failure_rolls_back_approve(client, db, monkeypatch):
    register_user(client, username="stu07")
    _submit(client, "stu07")
    row = _only_request(db)

    def boom(*args, **kwargs):
        raise RuntimeError("audit down")

    monkeypatch.setattr(
        "app.services.password_reset_service.audit_service.record", boom
    )
    with pytest.raises(RuntimeError):
        _approve(client, admin_headers(client, db), row.id)

    row = _only_request(db)
    user = _user(db, "stu07")
    assert row.status == "pending"
    assert user.must_change_password is False
    assert user.token_version == 0


# --- 拒绝 / 重发 -------------------------------------------------------------


def test_reject_flow_and_state_guards(client, db):
    register_user(client, username="stu08")
    _submit(client, "stu08")
    row = _only_request(db)
    headers = admin_headers(client, db)

    rejected = client.post(
        f"{ADMIN_REQUESTS}/{row.id}/reject", json={"reason": "信息不符"}, headers=headers
    )
    assert rejected.status_code == 200, rejected.text
    assert rejected.json()["request"]["status"] == "rejected"

    again = client.post(
        f"{ADMIN_REQUESTS}/{row.id}/reject", json={"reason": "再说一次"}, headers=headers
    )
    assert again.status_code == 409
    assert _approve(client, headers, row.id).status_code == 409


def test_regenerate_only_after_approve(client, db):
    register_user(client, username="stu09")
    _submit(client, "stu09")
    row = _only_request(db)
    headers = admin_headers(client, db)

    early = client.post(
        f"{ADMIN_REQUESTS}/{row.id}/regenerate-temp-password", headers=headers
    )
    assert early.status_code == 409
    assert early.json()["detail"]["code"] == "RESET_REQUEST_STATE_INVALID"

    approved = _approve(client, headers, row.id)
    first_password = approved.json()["temporary_password"]
    regenerated = client.post(
        f"{ADMIN_REQUESTS}/{row.id}/regenerate-temp-password", headers=headers
    )
    assert regenerated.status_code == 200, regenerated.text
    assert regenerated.headers.get("cache-control") == "no-store"
    second_password = regenerated.json()["temporary_password"]
    assert second_password != first_password

    # 旧临时密码立即失效，新临时密码可登录；版本再 +1
    old_login = client.post(
        "/api/v1/auth/login", json={"username": "stu09", "password": first_password}
    )
    assert old_login.status_code == 401
    new_login = client.post(
        "/api/v1/auth/login", json={"username": "stu09", "password": second_password}
    )
    assert new_login.status_code == 200
    assert _user(db, "stu09").token_version == 2

    # 审计 before 必须是旧过期时间（条件 UPDATE 会同步会话对象，不能直接读 row）
    session = db()
    try:
        regen_audit = session.scalars(
            select(AdminAuditLog).where(AdminAuditLog.action == "password_request.regenerate")
        ).one()
        assert regen_audit.before_json["expires_at"] != regen_audit.after_json["expires_at"]
        assert regen_audit.before_json["expires_at"] < regen_audit.after_json["expires_at"]
    finally:
        session.close()


def test_regenerate_after_used_is_409(client, db):
    """学生改完密码后旧单已兑现，不能再重发临时密码顶掉刚设好的新密码。"""
    register_user(client, username="stu_used")
    _submit(client, "stu_used")
    row = _only_request(db)
    headers = admin_headers(client, db)
    temp_password = _approve(client, headers, row.id).json()["temporary_password"]

    login = client.post(
        "/api/v1/auth/login", json={"username": "stu_used", "password": temp_password}
    )
    token = login.json()["access_token"]
    changed = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": temp_password, "new_password": "settled-pass-1"},
        headers=auth_headers(token),
    )
    assert changed.status_code == 204
    assert _only_request(db).used_at is not None

    resp = client.post(
        f"{ADMIN_REQUESTS}/{row.id}/regenerate-temp-password", headers=headers
    )
    assert resp.status_code == 409
    assert resp.json()["detail"]["code"] == "RESET_REQUEST_STATE_INVALID"
    assert "已兑现" in resp.json()["detail"]["message"]

    # 学生刚设的密码仍然有效，没有被顶掉
    ok = client.post(
        "/api/v1/auth/login", json={"username": "stu_used", "password": "settled-pass-1"}
    )
    assert ok.status_code == 200


# --- 过期门禁 ---------------------------------------------------------------


def test_expired_temp_password_blocks_login_and_business_but_not_me_or_logout(client, db):
    register_user(client, username="stu10")
    _submit(client, "stu10")
    row = _only_request(db)
    headers = admin_headers(client, db)
    temp_password = _approve(client, headers, row.id).json()["temporary_password"]

    login = client.post(
        "/api/v1/auth/login", json={"username": "stu10", "password": temp_password}
    )
    assert login.status_code == 200
    token = login.json()["access_token"]

    session = db()
    try:
        user = session.scalar(select(User).where(User.username == "stu10"))
        user.temp_password_expires_at = utcnow() - timedelta(seconds=1)
        session.commit()
    finally:
        session.close()

    expired = client.post(
        "/api/v1/auth/login", json={"username": "stu10", "password": temp_password}
    )
    assert expired.status_code == 403
    assert expired.json()["detail"]["code"] == "TEMP_PASSWORD_EXPIRED"

    blocked = client.get("/api/v1/questions", headers=auth_headers(token))
    assert blocked.status_code == 403
    assert blocked.json()["detail"]["code"] == "TEMP_PASSWORD_EXPIRED"
    change = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": temp_password, "new_password": "new-pass-456"},
        headers=auth_headers(token),
    )
    assert change.status_code == 403
    assert change.json()["detail"]["code"] == "TEMP_PASSWORD_EXPIRED"
    assert client.get("/api/v1/auth/me", headers=auth_headers(token)).status_code == 200
    assert client.post("/api/v1/auth/logout", headers=auth_headers(token)).status_code == 204
