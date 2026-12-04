"""ADM-003/007/011：管理端只读端点的越权与真实数据口径。"""
from __future__ import annotations

from datetime import timedelta

import pytest
from sqlalchemy import select

from app.core.security import hash_password
from app.db.base import utcnow
from app.models import (
    AdminAuditLog,
    AiCallLog,
    GeneratedQuestion,
    GenerationTask,
    PasswordResetRequest,
    PracticeRecord,
    Question,
    User,
)
from app.services.admin_actions import label
from tests.conftest import admin_headers, auth_headers, create_admin, register_user

READ_PATHS = [
    "/api/v1/admin/overview",
    "/api/v1/admin/users",
    "/api/v1/admin/questions",
    "/api/v1/admin/tasks",
    "/api/v1/admin/ai-logs",
    "/api/v1/admin/audit",
    "/api/v1/admin/alerts",
    "/api/v1/admin/system",
    "/api/v1/admin/password-requests",
    "/api/v1/admin/questions",
    # 详情端点单独覆盖：以后把端点挪出受保护 router 时，这里要能红
    "/api/v1/admin/users/999999",
    "/api/v1/admin/questions/999999",
    "/api/v1/admin/tasks/999999",
    "/api/v1/admin/ai-logs/999999",
    "/api/v1/admin/audit/999999",
    "/api/v1/admin/password-requests/999999",
]


def _seed(db):
    """两名学生（一个禁用）+ 题目/生成题/练习/任务/AI 日志/密码申请。"""
    session = db()
    try:
        alpha = User(
            username="alpha",
            email="alpha@example.com",
            password_hash=hash_password("p@ssw0rd9"),
        )
        beta = User(
            username="beta",
            email="beta@example.com",
            password_hash=hash_password("p@ssw0rd9"),
            disabled_at=utcnow(),
            disabled_reason="测试禁用",
        )
        session.add_all([alpha, beta])
        session.flush()

        question = Question(
            user_id=alpha.id,
            subject="高等数学",
            source_type="text",
            content_md="求函数 $f(x)=x^3-3x+1$ 的极值。",
            question_type="solve",
            analysis={
                "knowledge_points": ["导数", "极值"],
                "error_reasons": ["符号判断错误"],
            },
            difficulty="medium",
        )
        hidden = Question(
            user_id=alpha.id,
            subject="线性代数",
            source_type="text",
            content_md="已隐藏的题",
            question_type="solve",
            status="hidden",
        )
        deleted = Question(
            user_id=alpha.id,
            subject="线性代数",
            source_type="text",
            content_md="已删除的题",
            question_type="solve",
            deleted_at=utcnow(),
        )
        session.add_all([question, hidden, deleted])
        session.flush()

        generated = GeneratedQuestion(
            parent_question_id=question.id,
            user_id=alpha.id,
            content_md="相似题",
            answer_md="答案",
            explanation_md="解析",
        )
        session.add(generated)
        session.flush()
        session.add(
            PracticeRecord(
                user_id=alpha.id, generated_question_id=generated.id, is_correct=True
            )
        )

        now = utcnow()
        tasks = [
            GenerationTask(
                question_id=question.id,
                user_id=alpha.id,
                stage="analysis",
                status="failed",
                error_code="AI_TIMEOUT",
                error_message="超时",
                finished_at=now,
            ),
            GenerationTask(
                question_id=question.id,
                user_id=alpha.id,
                stage="quiz",
                status="failed",
                error_code="AI_TIMEOUT",
                finished_at=now,
            ),
            GenerationTask(
                question_id=question.id,
                user_id=alpha.id,
                stage="quiz",
                status="failed",
                error_code="AI_TIMEOUT",
                finished_at=now,
            ),
            GenerationTask(
                question_id=question.id,
                user_id=alpha.id,
                stage="analysis",
                status="queued",
            ),
            GenerationTask(
                question_id=question.id,
                user_id=alpha.id,
                stage="quiz",
                status="done",
                started_at=now - timedelta(seconds=30),
                finished_at=now,
            ),
        ]
        session.add_all(tasks)

        session.add_all(
            [
                AiCallLog(
                    user_id=alpha.id,
                    question_id=question.id,
                    operation="analysis",
                    model="deepseek-flash",
                    prompt_version="analyze_v3",
                    key_source="system",
                    input_tokens=1200,
                    output_tokens=300,
                    latency_ms=30_000,
                    queue_wait_ms=400,
                    status="success",
                    raw_response="原始输出",
                ),
                AiCallLog(
                    user_id=alpha.id,
                    operation="quiz",
                    model="deepseek-flash",
                    prompt_version="quiz_v3",
                    key_source="system",
                    latency_ms=52_000,
                    status="error",
                    error_code="AI_TIMEOUT",
                ),
            ]
        )

        session.add(
            PasswordResetRequest(
                user_id=beta.id,
                username="beta",
                submitted_email="beta@example.com",
                reason="忘记密码",
                status="pending",
            )
        )
        session.commit()
    finally:
        session.close()


@pytest.mark.parametrize("path", READ_PATHS)
def test_student_token_is_rejected_on_every_read_endpoint(client, db, path):
    student = register_user(client, username="student01")
    resp = client.get(path, headers=auth_headers(student["access_token"]))
    assert resp.status_code == 403
    assert resp.json()["detail"]["code"] == "ADMIN_REQUIRED"

    assert client.get(path).status_code == 401


def test_overview_numbers_match_database(client, db):
    _seed(db)
    headers = admin_headers(client, db)

    body = client.get("/api/v1/admin/overview", headers=headers).json()
    stats = body["stats"]
    assert stats["users"] == {"total": 2, "active": 1, "disabled": 1, "new_7d": 2}
    assert stats["content"]["questions"] == 2  # 软删的不算
    assert stats["content"]["generated"] == 1
    assert stats["content"]["practice"] == 1
    assert stats["content"]["hidden"] == 1
    assert stats["ai"]["calls_24h"] == 2
    assert stats["ai"]["success_rate"] == 50.0
    assert stats["ai"]["p95_latency_ms"] == 52_000
    assert stats["ai"]["input_tokens"] == 1200
    assert stats["ai"]["estimated_cost"] is None
    assert stats["tasks"]["queued"] == 1
    assert stats["tasks"]["failed"] == 3
    assert stats["tasks"]["done_24h"] == 1
    assert stats["password_requests"]["pending"] == 1

    # 失败任务与待审批申请带真实数据，且 DTO 按前端 camelCase 输出
    assert len(body["failed_tasks"]) == 3
    failed = body["failed_tasks"][0]
    assert failed["code"] == f"T-{failed['id']}"
    assert failed["errorCode"] == "AI_TIMEOUT"
    assert failed["username"] == "alpha"
    assert body["pending_password_requests"][0]["username"] == "beta"

    alert_ids = {alert["id"] for alert in body["alerts"]}
    assert {"tasks_failed", "password_pending"} <= alert_ids
    assert len(body["trend"]["success"]) == 7


def test_users_list_filters_and_never_leaks_hash(client, db):
    _seed(db)
    headers = admin_headers(client, db)

    body = client.get("/api/v1/admin/users", headers=headers).json()
    assert body["total"] == 2
    assert {item["username"] for item in body["items"]} == {"alpha", "beta"}
    item = next(row for row in body["items"] if row["username"] == "alpha")
    assert item["createdAt"]
    assert item["lastLogin"] is None
    assert item["hasPersonalKey"] is False
    assert item["questions"] == 2  # 隐藏算，软删不算
    assert "password_hash" not in item

    disabled = client.get(
        "/api/v1/admin/users?status=disabled", headers=headers
    ).json()
    assert [row["username"] for row in disabled["items"]] == ["beta"]

    search = client.get("/api/v1/admin/users?q=alpha", headers=headers).json()
    assert [row["username"] for row in search["items"]] == ["alpha"]

    # 通配符必须被转义：`%` / `_` 不能当 LIKE 通配符用（复核单 §7.1）
    for wildcard in ("%", "_"):
        assert (
            client.get(
                "/api/v1/admin/users", params={"q": wildcard}, headers=headers
            ).json()["total"]
            == 0
        )

    # 管理员账号不进学生列表、也不能按 id 探
    admin = create_admin(client, db, username="admin02")
    me_id = client.get(
        "/api/v1/admin/me", headers=auth_headers(admin["access_token"])
    ).json()["id"]
    assert all(row["username"] != "admin02" for row in body["items"])
    assert (
        client.get(f"/api/v1/admin/users/{me_id}", headers=headers).status_code == 404
    )


def test_user_detail_includes_recent_tasks_and_requests(client, db):
    _seed(db)
    headers = admin_headers(client, db)
    users = client.get("/api/v1/admin/users", headers=headers).json()["items"]
    beta = next(row for row in users if row["username"] == "beta")
    alpha = next(row for row in users if row["username"] == "alpha")

    detail = client.get(f"/api/v1/admin/users/{beta['id']}", headers=headers).json()
    assert detail["status"] == "disabled"
    assert detail["disabledReason"] == "测试禁用"
    assert [row["username"] for row in detail["passwordRequests"]] == ["beta"]
    assert detail["passwordRequests"][0]["emailMatches"] is True
    assert detail["passwordRequests"][0]["usedAt"] is None

    alpha_detail = client.get(
        f"/api/v1/admin/users/{alpha['id']}", headers=headers
    ).json()
    assert len(alpha_detail["recentTasks"]) == 3


def test_questions_list_detail_and_moderation(client, db):
    _seed(db)
    headers = admin_headers(client, db)

    body = client.get("/api/v1/admin/questions", headers=headers).json()
    assert body["total"] == 2
    active = next(row for row in body["items"] if row["status"] == "active")
    hidden = next(row for row in body["items"] if row["status"] == "hidden")
    assert active["username"] == "alpha"
    assert active["generated"] == 1
    assert active["practice"] == 1
    assert active["hasImage"] is False
    assert active["flagged"] is False
    assert hidden["id"] != active["id"]

    assert client.get(
        "/api/v1/admin/questions", params={"status": "active"}, headers=headers
    ).json()["total"] == 1
    assert client.get(
        "/api/v1/admin/questions", params={"status": "hidden"}, headers=headers
    ).json()["total"] == 1
    assert client.get(
        "/api/v1/admin/questions", params={"q": "alpha"}, headers=headers
    ).json()["total"] == 2
    assert client.get(
        "/api/v1/admin/questions", params={"q": active["id"]}, headers=headers
    ).json()["total"] == 1

    detail = client.get(
        f"/api/v1/admin/questions/{active['id']}", headers=headers
    ).json()
    assert detail["contentMd"].startswith("求函数")
    assert len(detail["generatedQuestions"]) == 1
    assert len(detail["tasks"]) == 5
    assert detail["recentAudit"] == []

    moderated = client.post(
        f"/api/v1/admin/questions/{active['id']}/moderation",
        json={"hidden": True, "reason": "题干含误识别内容"},
        headers=headers,
    )
    assert moderated.status_code == 200, moderated.text
    assert moderated.json()["question"]["status"] == "hidden"
    assert moderated.json()["audit_id"]
    assert client.get(
        "/api/v1/admin/questions", params={"status": "hidden"}, headers=headers
    ).json()["total"] == 2

    flagged = client.post(
        f"/api/v1/admin/questions/{active['id']}/moderation",
        json={"flagged": True, "reason": "模型输出明显跑题"},
        headers=headers,
    )
    assert flagged.status_code == 200, flagged.text
    assert flagged.json()["question"]["flagged"] is True
    assert client.get(
        "/api/v1/admin/questions", params={"flagged": True}, headers=headers
    ).json()["total"] == 1

    restored = client.post(
        f"/api/v1/admin/questions/{active['id']}/moderation",
        json={"hidden": False},
        headers=headers,
    )
    assert restored.status_code == 200, restored.text
    assert restored.json()["question"]["status"] == "active"

    assert client.post(
        f"/api/v1/admin/questions/{active['id']}/moderation",
        json={"hidden": True, "reason": "x"},
        headers=headers,
    ).status_code == 400
    assert client.post(
        f"/api/v1/admin/questions/{active['id']}/moderation",
        json={},
        headers=headers,
    ).status_code == 400

    student = register_user(client, username="student01")
    assert client.post(
        f"/api/v1/admin/questions/{active['id']}/moderation",
        json={"hidden": True, "reason": "越权尝试"},
        headers=auth_headers(student["access_token"]),
    ).status_code == 403


def test_hidden_question_is_invisible_to_student_surfaces(client, db):
    _seed(db)
    admin = admin_headers(client, db)
    login = client.post(
        "/api/v1/auth/login",
        json={"username": "alpha", "password": "p@ssw0rd9"},
    )
    assert login.status_code == 200, login.text
    student = auth_headers(login.cookies.get("bababoi_session"))

    visible = client.get("/api/v1/questions", headers=student).json()
    assert visible["total"] == 1
    assert visible["items"][0]["subject"] == "高等数学"

    assert client.get("/api/v1/stats/overview", headers=student).json()[
        "total_questions"
    ] == 1

    active_id = visible["items"][0]["id"]
    hidden = next(
        row
        for row in client.get("/api/v1/admin/questions", headers=admin).json()[
            "items"
        ]
        if row["status"] == "hidden"
    )
    assert client.get(f"/api/v1/questions/{hidden['id']}", headers=student).status_code == 404

    detail = client.get(
        f"/api/v1/questions/{active_id}",
        params={"include": "generated"},
        headers=student,
    ).json()
    generated_id = detail["generated_questions"][0]["id"]

    assert client.post(
        f"/api/v1/admin/questions/{active_id}/moderation",
        json={"hidden": True, "reason": "学生端可见性回归"},
        headers=admin,
    ).status_code == 200
    assert client.get("/api/v1/questions", headers=student).json()["total"] == 0
    assert client.get(f"/api/v1/questions/{active_id}", headers=student).status_code == 404
    assert client.get("/api/v1/stats/overview", headers=student).json()[
        "total_questions"
    ] == 0
    assert client.post(
        "/api/v1/practice-records",
        json={
            "generated_question_id": generated_id,
            "is_correct": True,
            "duration_seconds": 10,
        },
        headers=student,
    ).status_code == 404


def test_tasks_list_and_timeline_use_real_fields(client, db):
    _seed(db)
    headers = admin_headers(client, db)

    failed = client.get("/api/v1/admin/tasks?status=failed", headers=headers).json()
    assert failed["total"] == 3
    task = failed["items"][0]
    assert task["duration"] == "—"  # 失败且没有 started_at
    assert task["createdAt"]
    assert "T-" in task["code"]

    done = client.get("/api/v1/admin/tasks?status=done", headers=headers).json()
    assert done["items"][0]["duration"] == "30 秒"

    queued = client.get("/api/v1/admin/tasks?status=queued", headers=headers).json()
    assert queued["items"][0]["duration"].startswith("等待 ")

    detail = client.get(f"/api/v1/admin/tasks/{task['id']}", headers=headers).json()
    assert [item["key"] for item in detail["timeline"]][0] == "created"
    assert {item["title"] for item in detail["timeline"]} >= {"任务入队", "执行失败"}

    search = client.get("/api/v1/admin/tasks?q=alpha", headers=headers).json()
    assert search["total"] == 5
    code = search["items"][0]["code"]
    assert client.get(f"/api/v1/admin/tasks?q={code}", headers=headers).json()["total"] == 1


def test_ai_logs_never_include_raw_and_format_display(client, db):
    _seed(db)
    headers = admin_headers(client, db)

    body = client.get("/api/v1/admin/ai-logs", headers=headers).json()
    assert body["total"] == 2
    success = next(row for row in body["items"] if row["status"] == "success")
    assert "raw" not in success
    assert success["hasRaw"] is True
    assert success["latency"] == "30.0s"
    assert success["queueWait"] == "0.4s"
    assert success["tokens"] == "1.5k"
    assert success["promptVersion"] == "analyze_v3"
    assert success["username"] == "alpha"
    # 生产写库值 analysis/quiz → 管理端枚举 analyze/generate（#124 review P1）
    assert success["operation"] == "analyze"

    by_operation = client.get(
        "/api/v1/admin/ai-logs?operation=analyze", headers=headers
    ).json()
    assert by_operation["total"] == 1
    assert by_operation["items"][0]["operation"] == "analyze"
    generated = client.get(
        "/api/v1/admin/ai-logs?operation=generate", headers=headers
    ).json()
    assert generated["total"] == 1
    assert generated["items"][0]["operation"] == "generate"
    assert client.get(
        "/api/v1/admin/ai-logs?operation=vision", headers=headers
    ).json()["total"] == 0

    errors = client.get(
        "/api/v1/admin/ai-logs?status=error", headers=headers
    ).json()
    assert errors["total"] == 1
    assert errors["items"][0]["tokens"] == "—"

    detail = client.get(
        f"/api/v1/admin/ai-logs/{success['id']}", headers=headers
    ).json()
    assert "raw" not in detail


def test_audit_search_matches_chinese_label_and_filters_result(client, db):
    _seed(db)
    headers = admin_headers(client, db)  # 登录本身写一条 admin.login

    body = client.get("/api/v1/admin/audit", headers=headers).json()
    assert body["total"] == 1
    log = body["items"][0]
    assert log["action"] == "admin.login"
    assert log["admin"] == "admin01"
    assert log["time"]
    assert label("admin.login") == "管理员登录"

    chinese = client.get(
        "/api/v1/admin/audit?q=管理员登录", headers=headers
    ).json()
    assert chinese["total"] == 1
    assert (
        client.get("/api/v1/admin/audit?q=不存在的词", headers=headers).json()["total"]
        == 0
    )

    detail = client.get(
        f"/api/v1/admin/audit/{log['id']}", headers=headers
    ).json()
    assert detail["id"] == log["id"]


def test_alerts_are_derived_and_include_target(client, db):
    _seed(db)
    headers = admin_headers(client, db)
    alerts = client.get("/api/v1/admin/alerts", headers=headers).json()
    assert isinstance(alerts, list)
    tasks = next(row for row in alerts if row["id"] == "tasks_failed")
    assert tasks["status"] == "active"
    assert tasks["current"] >= 3
    assert tasks["target"]["to"] == "/tasks?status=failed"
    assert tasks["acknowledgedBy"] is None

    # 失败率告警的 current 是百分比（1 error / 2 calls = 50%），不是失败次数
    error_rate = next(row for row in alerts if row["id"] == "ai_error_rate")
    assert error_rate["current"] == 50.0
    assert error_rate["threshold"] == 10


def test_system_reports_real_environment_and_no_secrets(client, db):
    _seed(db)
    headers = admin_headers(client, db)
    body = client.get("/api/v1/admin/system", headers=headers).json()

    assert body["environment"]["app_env"] == "development"
    assert body["environment"]["is_demo"] is True  # 测试强制 LLM_MOCK
    assert body["environment"]["database"] == "sqlite"
    assert body["generated_at"]
    keys = {check["key"] for check in body["checks"]}
    assert keys == {"api", "database", "worker", "llm"}
    assert all(check["checkedAt"] for check in body["checks"])
    assert body["events"]  # 真实事件（任务/AI/审计）

    raw = str(body)
    assert "jwt_secret" not in raw.lower()
    assert "password_hash" not in raw.lower()


def test_questions_list_filters_and_counts(client, db):
    _seed(db)
    headers = admin_headers(client, db)

    body = client.get("/api/v1/admin/questions", headers=headers).json()
    assert body["total"] == 2  # 隐藏算，软删不算
    item = next(row for row in body["items"] if row["subject"] == "高等数学")
    assert item["username"] == "alpha"
    assert item["status"] == "active"
    assert item["type"] == "solve"
    assert item["generated"] == 1
    assert item["practice"] == 1
    assert item["hasImage"] is False
    assert item["flagged"] is False
    assert item["createdAt"]
    assert "考点：导数、极值" in item["analysis"]
    assert "难度：中等" in item["analysis"]

    hidden = client.get(
        "/api/v1/admin/questions", params={"status": "hidden"}, headers=headers
    ).json()
    assert hidden["total"] == 1
    assert hidden["items"][0]["status"] == "hidden"

    active = client.get(
        "/api/v1/admin/questions", params={"status": "active"}, headers=headers
    ).json()
    assert active["total"] == 1

    assert (
        client.get(
            "/api/v1/admin/questions", params={"q": "alpha"}, headers=headers
        ).json()["total"]
        == 2
    )
    assert (
        client.get(
            "/api/v1/admin/questions", params={"q": "极值"}, headers=headers
        ).json()["total"]
        == 1
    )
    assert (
        client.get(
            "/api/v1/admin/questions",
            params={"q": str(item["id"])},
            headers=headers,
        ).json()["total"]
        == 1
    )

    # 标记列尚未落库（ADM-012）：flagged=true 为空，false 与 all 相同
    assert (
        client.get(
            "/api/v1/admin/questions", params={"flagged": "true"}, headers=headers
        ).json()["total"]
        == 0
    )
    assert (
        client.get(
            "/api/v1/admin/questions", params={"flagged": "false"}, headers=headers
        ).json()["total"]
        == 2
    )

    # 通配符必须转义
    assert (
        client.get(
            "/api/v1/admin/questions", params={"q": "%"}, headers=headers
        ).json()["total"]
        == 0
    )


def test_questions_list_survives_malformed_analysis(client, db):
    """单条脏 analysis（list）不能让整个列表 500。"""
    _seed(db)
    session = db()
    try:
        question = session.scalar(
            select(Question).where(Question.content_md.like("%极值%"))
        )
        question.analysis = ["导数", "极值"]
        session.commit()
    finally:
        session.close()

    resp = client.get("/api/v1/admin/questions", headers=admin_headers(client, db))
    assert resp.status_code == 200, resp.text
    item = next(row for row in resp.json()["items"] if row["subject"] == "高等数学")
    assert "考点" not in item["analysis"]


def test_question_detail_includes_generated_tasks_and_audit(client, db):
    _seed(db)
    headers = admin_headers(client, db)
    listing = client.get("/api/v1/admin/questions", headers=headers).json()["items"]
    question = next(row for row in listing if row["subject"] == "高等数学")
    question_id = question["id"]

    session = db()
    try:
        session.add(
            AdminAuditLog(
                actor_username="admin01",
                action="question.hide",
                target_type="question",
                target_id=str(question_id),
                target_label=f"Q-{question_id}",
            )
        )
        session.commit()
    finally:
        session.close()

    detail = client.get(
        f"/api/v1/admin/questions/{question_id}", headers=headers
    ).json()
    assert detail["contentMd"].startswith("求函数")
    assert detail["sourceType"] == "text"
    assert detail["tags"] == []
    assert detail["imagePath"] is None
    assert len(detail["generatedQuestions"]) == 1
    generated = detail["generatedQuestions"][0]
    assert generated["contentMd"] == "相似题"
    assert generated["validationStatus"] == "valid"
    assert len(detail["tasks"]) >= 4
    assert detail["tasks"][0]["code"].startswith("T-")
    assert [row["action"] for row in detail["recentAudit"]] == ["question.hide"]

    missing = client.get("/api/v1/admin/questions/999999", headers=headers)
    assert missing.status_code == 404
    assert missing.json()["detail"]["code"] == "NOT_FOUND"
