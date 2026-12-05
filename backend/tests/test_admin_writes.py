"""ADM-005/007/008/011：管理端写操作与审计。"""
from __future__ import annotations

from datetime import timedelta

import pytest
from sqlalchemy import select, update

from app.db.base import utcnow
from app.models import AdminAlertAck, AdminAuditLog, AiCallLog, GenerationTask, Question, User
from tests.conftest import admin_headers, auth_headers, create_admin, register_user

USERS = "/api/v1/admin/users"
TASKS = "/api/v1/admin/tasks"
AI_LOGS = "/api/v1/admin/ai-logs"
ALERTS = "/api/v1/admin/alerts"


def _uid(db, username: str) -> int:
    session = db()
    try:
        return session.scalar(select(User.id).where(User.username == username))
    finally:
        session.close()


def _seed_content(db, username: str) -> dict:
    session = db()
    try:
        uid = session.scalar(select(User.id).where(User.username == username))
        question = Question(
            user_id=uid,
            subject="高等数学",
            source_type="text",
            content_md="求函数的极值。",
            question_type="solve",
        )
        session.add(question)
        session.flush()

        failed = GenerationTask(
            question_id=question.id,
            user_id=uid,
            stage="quiz",
            status="failed",
            error_code="AI_TIMEOUT",
            error_message="超时",
            target_index=1,
        )
        queued = GenerationTask(
            question_id=question.id,
            user_id=uid,
            stage="quiz",
            status="queued",
            target_index=2,
        )
        running = GenerationTask(
            question_id=question.id,
            user_id=uid,
            stage="quiz",
            status="running",
            target_index=3,
        )
        maxed = GenerationTask(
            question_id=question.id,
            user_id=uid,
            stage="quiz",
            status="failed",
            retry_index=3,
            target_index=1,
        )
        ai = AiCallLog(
            user_id=uid,
            question_id=question.id,
            operation="analysis",
            model="deepseek-flash",
            prompt_version="analyze_v3",
            status="success",
            raw_response="原始输出",
        )
        long_ai = AiCallLog(
            user_id=uid,
            question_id=question.id,
            operation="analysis",
            model="deepseek-flash",
            prompt_version="analyze_v3",
            status="success",
            raw_response="x" * 9000,
        )
        session.add_all([failed, queued, running, maxed, ai, long_ai])
        session.commit()
        return {
            "question_id": question.id,
            "failed": failed.id,
            "queued": queued.id,
            "running": running.id,
            "maxed": maxed.id,
            "ai": ai.id,
            "long_ai": long_ai.id,
        }
    finally:
        session.close()


def _audit_actions(db) -> list[str]:
    session = db()
    try:
        return list(
            session.scalars(select(AdminAuditLog.action).order_by(AdminAuditLog.id))
        )
    finally:
        session.close()


def test_user_disable_enable_and_audit(client, db):
    student = register_user(client, username="stu_disable")
    uid = _uid(db, "stu_disable")
    headers = admin_headers(client, db)

    disabled = client.post(
        f"{USERS}/{uid}/status",
        json={"status": "disabled", "reason": "测试封禁"},
        headers=headers,
    )
    assert disabled.status_code == 200, disabled.text
    assert disabled.json()["user"]["status"] == "disabled"
    assert disabled.json()["user"]["disabledReason"] == "测试封禁"

    session = db()
    try:
        user = session.get(User, uid)
        assert user.disabled_at is not None
        assert user.token_version == 1
    finally:
        session.close()
    assert client.get(
        "/api/v1/auth/me", headers=auth_headers(student["access_token"])
    ).status_code == 401
    assert "user.disable" in _audit_actions(db)

    enabled = client.post(
        f"{USERS}/{uid}/status", json={"status": "active"}, headers=headers
    )
    assert enabled.status_code == 200
    assert enabled.json()["user"]["status"] == "active"
    session = db()
    try:
        user = session.get(User, uid)
        assert user.disabled_at is None
        assert user.disabled_reason is None
        assert user.token_version == 1
    finally:
        session.close()
    assert "user.enable" in _audit_actions(db)

    short_reason = client.post(
        f"{USERS}/{uid}/status",
        json={"status": "disabled", "reason": "短"},
        headers=headers,
    )
    assert short_reason.status_code == 400
    assert short_reason.json()["detail"]["code"] == "VALIDATION_ERROR"

    admin = create_admin(client, db, username="admin02")
    admin_id = _uid(db, "admin02")
    assert (
        client.post(
            f"{USERS}/{admin_id}/status",
            json={"status": "disabled", "reason": "测试封禁"},
            headers=auth_headers(admin["access_token"]),
        ).status_code
        == 404
    )


def test_force_logout_invalidates_tokens(client, db):
    student = register_user(client, username="stu_logout")
    uid = _uid(db, "stu_logout")
    headers = admin_headers(client, db)

    resp = client.post(f"{USERS}/{uid}/force-logout", headers=headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "ok"
    assert resp.json()["audit_id"] > 0
    assert client.get(
        "/api/v1/auth/me", headers=auth_headers(student["access_token"])
    ).status_code == 401
    assert "user.force_logout" in _audit_actions(db)


def test_task_retry_rules_and_audit(client, db):
    register_user(client, username="stu_task")
    ids = _seed_content(db, "stu_task")
    headers = admin_headers(client, db)

    retried = client.post(f"{TASKS}/{ids['failed']}/retry", headers=headers)
    assert retried.status_code == 200, retried.text
    task = retried.json()["task"]
    assert task["status"] == "queued"
    assert task["errorCode"] is None
    assert task["retryIndex"] == 1
    assert task["startedAt"] is None
    assert task["finishedAt"] is None
    assert "task.retry" in _audit_actions(db)

    session = db()
    try:
        audit = session.scalars(
            select(AdminAuditLog)
            .where(AdminAuditLog.action == "task.retry")
            .order_by(AdminAuditLog.id.desc())
        ).first()
        assert audit.before_json["retry_index"] == 0
        assert audit.after_json["retry_index"] == 1
    finally:
        session.close()

    detail = client.get(f"{TASKS}/{ids['failed']}", headers=headers).json()
    assert detail["finishedAt"] is None
    assert [item["title"] for item in detail["timeline"]] == ["任务入队"]

    assert client.post(f"{TASKS}/{ids['failed']}/retry", headers=headers).status_code == 400
    maxed = client.post(f"{TASKS}/{ids['maxed']}/retry", headers=headers)
    assert maxed.status_code == 400
    assert "上限" in maxed.json()["detail"]["message"]
    assert client.post(f"{TASKS}/{ids['running']}/retry", headers=headers).status_code == 400
    assert client.post(f"{TASKS}/999999/retry", headers=headers).status_code == 404


def test_task_cancel_rules_and_audit(client, db):
    register_user(client, username="stu_cancel")
    ids = _seed_content(db, "stu_cancel")
    headers = admin_headers(client, db)

    canceled = client.post(f"{TASKS}/{ids['queued']}/cancel", headers=headers)
    assert canceled.status_code == 200, canceled.text
    task = canceled.json()["task"]
    assert task["status"] == "canceled"
    assert task["finishedAt"]
    assert "task.cancel" in _audit_actions(db)

    running = client.post(f"{TASKS}/{ids['running']}/cancel", headers=headers)
    assert running.status_code == 200, running.text
    assert running.json()["task"]["status"] == "canceled"
    assert client.post(f"{TASKS}/{ids['failed']}/cancel", headers=headers).status_code == 400


def test_ai_log_raw_is_capped_and_audited(client, db):
    register_user(client, username="stu_raw")
    ids = _seed_content(db, "stu_raw")
    headers = admin_headers(client, db)

    resp = client.post(
        f"{AI_LOGS}/{ids['ai']}/raw",
        json={"reason": "排查超时"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["raw"] == "原始输出"
    assert resp.json()["truncated"] is False
    assert resp.headers.get("cache-control") == "no-store"
    assert "ai_log.view_raw" in _audit_actions(db)

    long_resp = client.post(
        f"{AI_LOGS}/{ids['long_ai']}/raw",
        json={"reason": "排查超时"},
        headers=headers,
    )
    assert long_resp.status_code == 200
    assert len(long_resp.json()["raw"]) == 8000
    assert long_resp.json()["truncated"] is True

    assert (
        client.post(
            f"{AI_LOGS}/{ids['ai']}/raw", json={"reason": "x"}, headers=headers
        ).status_code
        == 400
    )
    assert (
        client.post(
            f"{AI_LOGS}/{ids['ai']}/raw", json={"reason": "  "}, headers=headers
        ).status_code
        == 400
    )
    assert (
        client.post(
            f"{AI_LOGS}/999999/raw", json={"reason": "排查超时"}, headers=headers
        ).status_code
        == 404
    )


def test_audit_export_csv_with_bom_and_filters(client, db, monkeypatch):
    headers = admin_headers(client, db)  # 登录本身写一条 admin.login

    resp = client.get("/api/v1/admin/audit/export.csv", headers=headers)
    assert resp.status_code == 200, resp.text
    assert resp.headers["content-type"].startswith("text/csv")
    assert resp.headers["x-truncated"] == "false"
    text = resp.content.decode("utf-8")
    assert text.startswith("\ufeff时间,管理员,动作")
    assert "管理员登录" in text
    assert "audit.export" in _audit_actions(db)

    # CSV 公式注入：用户可控内容不能以 = + - @ 开头进表格
    session = db()
    try:
        session.add(
            AdminAuditLog(
                actor_username="admin01",
                action="question.hide",
                target_type="question",
                target_label='=HYPERLINK("http://evil.example","点我")',
                result="success",
            )
        )
        session.commit()
    finally:
        session.close()
    injected = client.get("/api/v1/admin/audit/export.csv", headers=headers)
    assert "'=HYPERLINK" in injected.content.decode("utf-8")

    # 超过上限时通过响应头明示，不静默截断
    monkeypatch.setattr("app.services.admin_audit_export.EXPORT_MAX_ROWS", 1)
    truncated = client.get("/api/v1/admin/audit/export.csv", headers=headers)
    assert truncated.headers["x-truncated"] == "true"
    assert int(truncated.headers["x-total-count"]) >= 2
    lines = truncated.content.decode("utf-8").strip().splitlines()
    assert len(lines) == 2  # 表头 + 1 行

    failed = client.get(
        "/api/v1/admin/audit/export.csv?result=failed", headers=headers
    )
    assert failed.status_code == 200
    lines = failed.content.decode("utf-8").strip().splitlines()
    assert lines[0].startswith("\ufeff时间")
    assert len(lines) == 1  # 只有表头，没有 failed 记录


def test_task_retry_blocked_when_parent_deleted_or_hidden(client, db):
    register_user(client, username="stu_parent")
    ids = _seed_content(db, "stu_parent")
    headers = admin_headers(client, db)

    session = db()
    try:
        question = session.get(Question, ids["question_id"])
        question.status = "hidden"
        session.commit()
    finally:
        session.close()
    hidden = client.post(f"{TASKS}/{ids['failed']}/retry", headers=headers)
    assert hidden.status_code == 400
    assert "已删除或隐藏" in hidden.json()["detail"]["message"]

    session = db()
    try:
        question = session.get(Question, ids["question_id"])
        question.status = "confirmed"
        question.deleted_at = utcnow()
        session.commit()
    finally:
        session.close()
    deleted = client.post(f"{TASKS}/{ids['failed']}/retry", headers=headers)
    assert deleted.status_code == 400


def test_alert_ack_invalidated_by_new_event(client, db):
    register_user(client, username="stu_alert_retrigger")
    headers = admin_headers(client, db)

    def add_failed(count: int) -> None:
        session = db()
        try:
            uid = session.scalar(
                select(User.id).where(User.username == "stu_alert_retrigger")
            )
            question = Question(
                user_id=uid,
                subject="高等数学",
                source_type="text",
                content_md="题",
                question_type="solve",
            )
            session.add(question)
            session.flush()
            session.add_all(
                [
                    GenerationTask(
                        question_id=question.id,
                        user_id=uid,
                        stage="quiz",
                        status="failed",
                        error_code="AI_TIMEOUT",
                    )
                    for _ in range(count)
                ]
            )
            session.commit()
        finally:
            session.close()

    add_failed(3)
    assert (
        next(
            a
            for a in client.get(ALERTS, headers=headers).json()
            if a["id"] == "tasks_failed"
        )["status"]
        == "active"
    )
    ack = client.post(f"{ALERTS}/tasks_failed/ack", json={}, headers=headers)
    assert ack.status_code == 200
    assert ack.json()["status"] == "acknowledged"

    # 旧故障消失
    session = db()
    try:
        uid = session.scalar(
            select(User.id).where(User.username == "stu_alert_retrigger")
        )
        session.execute(
            update(GenerationTask)
            .where(GenerationTask.user_id == uid)
            .values(status="done")
        )
        session.commit()
    finally:
        session.close()
    assert not any(
        a["id"] == "tasks_failed" for a in client.get(ALERTS, headers=headers).json()
    )

    # 新故障在确认之后发生：旧确认不能把新事件吞掉
    add_failed(3)
    retriggered = next(
        a
        for a in client.get(ALERTS, headers=headers).json()
        if a["id"] == "tasks_failed"
    )
    assert retriggered["status"] == "active"
    assert retriggered["acknowledgedBy"] is None


def test_alert_ack_invalidated_by_task_failing_after_ack(client, db):
    """任务创建早于 ack、却在 ack 之后才失败：失败事件按 finished_at 计。"""
    register_user(client, username="stu_late_fail")
    headers = admin_headers(client, db)
    session = db()
    try:
        uid = session.scalar(select(User.id).where(User.username == "stu_late_fail"))
        question = Question(
            user_id=uid,
            subject="高等数学",
            source_type="text",
            content_md="题",
            question_type="solve",
        )
        session.add(question)
        session.flush()
        session.add_all(
            [
                GenerationTask(
                    question_id=question.id,
                    user_id=uid,
                    stage="quiz",
                    status="failed",
                    error_code="AI_TIMEOUT",
                    finished_at=utcnow(),
                )
                for _ in range(3)
            ]
        )
        late = GenerationTask(
            question_id=question.id,
            user_id=uid,
            stage="quiz",
            status="running",
            created_at=utcnow() - timedelta(minutes=20),
        )
        session.add(late)
        session.commit()
        late_id = late.id
    finally:
        session.close()

    assert (
        next(
            a
            for a in client.get(ALERTS, headers=headers).json()
            if a["id"] == "tasks_failed"
        )["status"]
        == "active"
    )
    ack = client.post(f"{ALERTS}/tasks_failed/ack", json={}, headers=headers)
    assert ack.status_code == 200
    assert ack.json()["status"] == "acknowledged"

    # ack 之后才失败：created_at 虽早于 ack，finished_at 晚于 ack，旧确认必须失效
    session = db()
    try:
        task = session.get(GenerationTask, late_id)
        task.status = "failed"
        task.error_code = "AI_TIMEOUT"
        task.finished_at = utcnow()
        session.commit()
    finally:
        session.close()

    alert = next(
        a
        for a in client.get(ALERTS, headers=headers).json()
        if a["id"] == "tasks_failed"
    )
    assert alert["status"] == "active"
    assert alert["current"] == 4  # 20 分钟前创建、刚失败的任务也要进窗口


def test_alert_ack_unack_and_audit(client, db):
    register_user(client, username="stu_alert")
    headers = admin_headers(client, db)
    session = db()
    try:
        uid = session.scalar(select(User.id).where(User.username == "stu_alert"))
        question = Question(
            user_id=uid,
            subject="高等数学",
            source_type="text",
            content_md="题",
            question_type="solve",
        )
        session.add(question)
        session.flush()
        session.add_all(
            [
                GenerationTask(
                    question_id=question.id,
                    user_id=uid,
                    stage="quiz",
                    status="failed",
                    error_code="AI_TIMEOUT",
                )
                for _ in range(3)
            ]
        )
        session.commit()
    finally:
        session.close()

    alerts = client.get(ALERTS, headers=headers).json()
    assert any(alert["id"] == "tasks_failed" for alert in alerts)

    ack = client.post(
        f"{ALERTS}/tasks_failed/ack",
        json={"note": "已知，处理中"},
        headers=headers,
    )
    assert ack.status_code == 200, ack.text
    assert ack.json()["status"] == "acknowledged"
    assert ack.json()["acknowledgedBy"] == "admin01"
    assert "alert.ack" in _audit_actions(db)

    session = db()
    try:
        row = session.get(AdminAlertAck, "tasks_failed")
        assert row is not None
        assert row.note == "已知，处理中"
    finally:
        session.close()

    again = client.get(ALERTS, headers=headers).json()
    assert next(a for a in again if a["id"] == "tasks_failed")["status"] == "acknowledged"

    # 契约允许省略 body：默认 note 为空
    no_body = client.post(f"{ALERTS}/tasks_failed/ack", headers=headers)
    assert no_body.status_code == 200, no_body.text
    session = db()
    try:
        assert session.get(AdminAlertAck, "tasks_failed").note is None
    finally:
        session.close()

    unack = client.post(f"{ALERTS}/tasks_failed/unack", headers=headers)
    assert unack.status_code == 204
    assert "alert.unack" in _audit_actions(db)

    unknown = client.post(f"{ALERTS}/no_such_alert/ack", json={}, headers=headers)
    assert unknown.status_code == 404


def test_student_token_rejected_on_admin_writes(client, db):
    student = register_user(client, username="stu_403")
    uid = _uid(db, "stu_403")
    headers = auth_headers(student["access_token"])
    cases = [
        ("post", f"{USERS}/{uid}/status", {"status": "active"}),
        ("post", f"{USERS}/{uid}/force-logout", None),
        ("post", f"{TASKS}/1/retry", None),
        ("post", f"{TASKS}/1/cancel", None),
        ("post", f"{AI_LOGS}/1/raw", {"reason": "测试"}),
        ("get", "/api/v1/admin/audit/export.csv", None),
        ("post", f"{ALERTS}/tasks_failed/ack", {}),
        ("post", f"{ALERTS}/tasks_failed/unack", None),
    ]
    for method, path, body in cases:
        kwargs = {"headers": headers}
        if body is not None:
            kwargs["json"] = body
        resp = getattr(client, method)(path, **kwargs)
        assert resp.status_code == 403, (path, resp.text)
        assert resp.json()["detail"]["code"] == "ADMIN_REQUIRED"


def test_audit_failure_rolls_back_disable(client, db, monkeypatch):
    register_user(client, username="stu_rollback")
    uid = _uid(db, "stu_rollback")
    headers = admin_headers(client, db)

    def boom(*args, **kwargs):
        raise RuntimeError("audit down")

    monkeypatch.setattr(
        "app.services.admin_write_service.audit_service.record", boom
    )
    with pytest.raises(RuntimeError):
        client.post(
            f"{USERS}/{uid}/status",
            json={"status": "disabled", "reason": "测试封禁"},
            headers=headers,
        )

    session = db()
    try:
        user = session.get(User, uid)
        assert user.disabled_at is None
        assert user.token_version == 0
    finally:
        session.close()
