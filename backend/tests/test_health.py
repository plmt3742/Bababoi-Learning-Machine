"""健康检查、错误信封与探活行为（BE-001 验收项 + issue #11 follow-up）。

/health 现在真的连库（13号 §4.2）：这里用临时 SQLite 和坏 URL 两种引擎覆盖
「可用 → 200」和「不可用 → 503」两条路径。
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine

from app.core.errors import ErrorCode
from app.core.observability import REQUEST_ID_HEADER
from app.db import session as db_session
from app.main import app

client = TestClient(app)


@pytest.fixture()
def good_engine(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{(tmp_path / 'health.db').as_posix()}")
    monkeypatch.setattr(db_session, "engine", engine)
    yield engine
    engine.dispose()


@pytest.fixture()
def dead_engine(monkeypatch):
    """指向一个不存在的 MySQL 端口；探活必须把它报成 unavailable 而不是抛异常。"""
    engine = create_engine("mysql+pymysql://nobody:nothing@127.0.0.1:1/nope")
    monkeypatch.setattr(db_session, "engine", engine)
    yield engine
    engine.dispose()


def test_health_checks_database_for_real(good_engine) -> None:
    resp = client.get("/api/v1/health")
    assert resp.status_code == 200, resp.text
    # 公网探活只回答活着没有：版本与依赖明细不进 body（#156 / ARTEX L3）
    assert resp.json() == {"status": "ok"}


def test_health_returns_503_when_database_unreachable(dead_engine) -> None:
    resp = client.get("/api/v1/health")
    assert resp.status_code == 503
    assert resp.json() == {"status": "degraded"}


def test_ready_reports_llm_config_without_calling_llm(good_engine, monkeypatch) -> None:
    from app.core.config import settings

    # 显式钉住 mock：本地 .env 可能配了真 Key（LLM_MOCK=false），
    # 不能依赖环境默认值，否则这条测试在开发机上必挂
    monkeypatch.setattr(settings, "llm_mock", True)
    resp = client.get("/api/v1/ready")
    assert resp.status_code == 200, resp.text
    checks = resp.json()["checks"]
    assert checks["db"] == "ok"
    assert checks["llm"] == "mock"


def test_ready_returns_503_when_llm_key_missing(good_engine, monkeypatch) -> None:
    from app.core.config import settings

    monkeypatch.setattr(settings, "llm_mock", False)
    monkeypatch.setattr(settings, "llm_api_key", "")
    resp = client.get("/api/v1/ready")
    assert resp.status_code == 503
    assert resp.json()["checks"]["llm"] == "missing_key"


def test_response_carries_request_id_header() -> None:
    resp = client.get("/api/v1/health")
    assert resp.headers[REQUEST_ID_HEADER].startswith("req_")


def test_upstream_request_id_is_reused() -> None:
    resp = client.get("/api/v1/health", headers={REQUEST_ID_HEADER: "req_frontend_1"})
    assert resp.headers[REQUEST_ID_HEADER] == "req_frontend_1"


def test_invalid_upstream_request_id_is_replaced() -> None:
    """客户端可控的 request_id 会进日志/审计：只接受单行安全字符（#156 / ARTEX L5）。"""
    resp = client.get(
        "/api/v1/health",
        headers={REQUEST_ID_HEADER: "my custom id !<script>"},
    )
    assert resp.status_code == 200
    assert resp.headers[REQUEST_ID_HEADER].startswith("req_")


def test_security_headers_are_present() -> None:
    resp = client.get("/api/v1/health")
    assert resp.headers["X-Content-Type-Options"] == "nosniff"
    assert resp.headers["X-Frame-Options"] == "DENY"
    assert resp.headers["Referrer-Policy"]
    assert resp.headers["Permissions-Policy"]
    assert "frame-ancestors 'none'" in resp.headers["Content-Security-Policy"]


def test_trailing_slash_does_not_reflect_host() -> None:
    """redirect_slashes 会用 Host 拼 Location；关掉后直接 404（#156 / ARTEX M4）。"""
    resp = client.get(
        "/api/v1/health/",
        headers={"Host": "evil.example"},
    )
    assert resp.status_code == 404
    assert "location" not in {key.lower() for key in resp.headers}


def test_unknown_path_uses_the_same_error_envelope() -> None:
    resp = client.get("/")
    assert resp.status_code == 404
    detail = resp.json()["detail"]
    assert detail["code"] == str(ErrorCode.NOT_FOUND)
    assert detail["request_id"].startswith("req_")
    assert "message" in detail


def test_method_not_allowed_is_not_reported_as_validation_error() -> None:
    """13号 §4.8：405 曾被统统标成 VALIDATION_ERROR，前端会误以为参数写错了。"""
    resp = client.put("/api/v1/health")
    assert resp.status_code == 405
    assert resp.json()["detail"]["code"] == str(ErrorCode.METHOD_NOT_ALLOWED)


def test_static_console_only_mounts_in_dev_or_local() -> None:
    """#115：/static 是无鉴权手工测试台；staging/production 都不能挂。

    部署模板是 APP_ENV=staging，按 "!= production" 判会在线上照样挂出去；
    白名单只认 development/local，以后新加的环境名也默认关。
    """
    from app.main import _static_console_enabled

    assert _static_console_enabled("development")
    assert _static_console_enabled("local")
    assert not _static_console_enabled("staging")
    assert not _static_console_enabled("production")
    assert not _static_console_enabled("preview")


def test_cors_allows_configured_origin() -> None:
    resp = client.get(
        "/api/v1/health", headers={"Origin": "http://localhost:5173"}
    )
    assert resp.headers.get("access-control-allow-origin") == "http://localhost:5173"


def test_startup_refuses_to_boot_without_jwt_secret() -> None:
    """issue #11 BE-003：JWT_SECRET 缺失要在启动时报清楚，而不是等第一个登录请求 500。"""
    from app.core.config import Settings

    broken = Settings(_env_file=None, jwt_secret="", llm_mock=True)
    with pytest.raises(RuntimeError, match="JWT_SECRET"):
        broken.validate_for_startup()

    no_key = Settings(_env_file=None, jwt_secret="x" * 32, llm_mock=False, llm_api_key="")
    with pytest.raises(RuntimeError, match="LLM_API_KEY"):
        no_key.validate_for_startup()
