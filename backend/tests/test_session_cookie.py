"""#156 P2-15：HttpOnly Cookie 会话 + CSRF 双提交。"""
from __future__ import annotations

import jwt
import pytest

from app.core.config import settings
from tests.conftest import (
    ADMIN_TEST_PASSWORD,
    TEST_SECRET,
    auth_headers,
    create_admin,
    register_user,
)


def _session_cookie(resp) -> str:
    token = resp.cookies.get(settings.session_cookie_name)
    assert token, "登录响应必须种下会话 Cookie"
    return token


def _csrf(client) -> str:
    value = client.cookies.get(settings.csrf_cookie_name)
    assert value, "首个响应必须种下 CSRF Cookie"
    return value


def test_login_sets_httponly_cookie_and_hides_token(client) -> None:
    resp = client.post(
        "/api/v1/auth/register",
        json={"username": "cookie_user", "password": "p@ssw0rd9"},
    )
    assert resp.status_code == 200, resp.text
    assert "access_token" not in resp.json()

    headers = resp.headers.get_list("set-cookie")
    session_header = next(h for h in headers if h.startswith(settings.session_cookie_name))
    assert "HttpOnly" in session_header
    assert "SameSite=lax" in session_header
    csrf_header = next(h for h in headers if h.startswith(settings.csrf_cookie_name))
    assert "HttpOnly" not in csrf_header


def test_cookie_auth_requires_csrf_for_unsafe_methods(client) -> None:
    resp = client.post(
        "/api/v1/auth/register",
        json={"username": "cookie_csrf", "password": "p@ssw0rd9"},
    )
    assert resp.status_code == 200, resp.text

    blocked = client.post("/api/v1/auth/logout")
    assert blocked.status_code == 403, blocked.text
    assert blocked.json()["detail"]["code"] == "AUTH_CSRF_INVALID"

    allowed = client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": _csrf(client)})
    assert allowed.status_code == 204, allowed.text
    assert settings.session_cookie_name not in allowed.cookies


def test_cookie_auth_reads_safe_methods_without_csrf(client) -> None:
    resp = client.post(
        "/api/v1/auth/register",
        json={"username": "cookie_read", "password": "p@ssw0rd9"},
    )
    assert resp.status_code == 200, resp.text
    me = client.get("/api/v1/auth/me")
    assert me.status_code == 200, me.text
    assert me.json()["username"] == "cookie_read"


def test_foreign_origin_is_blocked_before_auth(client) -> None:
    resp = client.post(
        "/api/v1/auth/login",
        json={"username": "nobody", "password": "x"},
        headers={"Origin": "https://evil.example"},
    )
    assert resp.status_code == 403, resp.text
    assert resp.json()["detail"]["code"] == "AUTH_CSRF_INVALID"


def test_same_origin_login_is_allowed(client, db) -> None:
    register_user(client, username="same_origin")
    resp = client.post(
        "/api/v1/auth/login",
        json={"username": "same_origin", "password": "p@ssw0rd9"},
        headers={"Origin": "http://testserver"},
    )
    assert resp.status_code == 200, resp.text


def test_bearer_clients_do_not_need_csrf(client, db) -> None:
    body = register_user(client, username="bearer_user")
    resp = client.post(
        "/api/v1/auth/logout",
        headers=auth_headers(body["access_token"]),
    )
    assert resp.status_code == 204, resp.text


def _ttl_seconds(token: str) -> int:
    claims = jwt.decode(token, TEST_SECRET, algorithms=["HS256"])
    return int(claims["exp"] - claims["iat"])


def test_admin_cookie_ttl_is_eight_hours(client, db) -> None:
    create_admin(client, db, username="ttl_admin")
    resp = client.post(
        "/api/v1/admin/auth/login",
        json={"username": "ttl_admin", "password": ADMIN_TEST_PASSWORD},
    )
    assert resp.status_code == 200, resp.text
    ttl = _ttl_seconds(_session_cookie(resp))
    assert abs(ttl - settings.admin_token_expire_hours * 3600) <= 5


def test_admin_via_student_login_still_gets_eight_hours(client, db) -> None:
    create_admin(client, db, username="ttl_admin_student")
    resp = client.post(
        "/api/v1/auth/login",
        json={"username": "ttl_admin_student", "password": ADMIN_TEST_PASSWORD},
    )
    assert resp.status_code == 200, resp.text
    ttl = _ttl_seconds(_session_cookie(resp))
    assert abs(ttl - settings.admin_token_expire_hours * 3600) <= 5


@pytest.mark.parametrize("username", ["CaseUser", "caseuser"])
def test_username_login_is_case_insensitive(client, username: str) -> None:
    register_user(client, username="CaseUser")
    resp = client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": "p@ssw0rd9"},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["user"]["username"] == "CaseUser"


def test_username_duplicate_is_case_insensitive(client) -> None:
    register_user(client, username="Alice_01")
    resp = client.post(
        "/api/v1/auth/register",
        json={"username": "alice_01", "password": "p@ssw0rd9"},
    )
    assert resp.status_code == 409, resp.text
    assert resp.json()["detail"]["code"] == "USERNAME_TAKEN"
    assert "不区分大小写" in resp.json()["detail"]["message"]
