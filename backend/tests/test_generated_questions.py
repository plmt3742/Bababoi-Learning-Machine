"""BE-015：生成题单题详情与重生成（05 §6.5）。"""
from __future__ import annotations

from sqlalchemy import select

from app.db.base import utcnow
from app.models import GeneratedQuestion, GenerationTask, Question, User
from tests.conftest import auth_headers, register_user

REGEN = "/api/v1/generated-questions/{}/regenerate"
DETAIL = "/api/v1/generated-questions/{}"


def _seed_generated(
    db,
    username: str,
    *,
    target_index: int | None = 2,
    difficulty: str | None = "medium",
    deleted: bool = False,
    parent_deleted: bool = False,
) -> tuple[int, int]:
    """返回 (question_id, generated_id)。"""
    session = db()
    try:
        user_id = session.scalar(select(User.id).where(User.username == username))
        question = Question(
            user_id=user_id,
            subject="高等数学",
            source_type="text",
            content_md="求函数的极值。",
            question_type="solve",
            deleted_at=utcnow() if parent_deleted else None,
        )
        session.add(question)
        session.flush()
        generated = GeneratedQuestion(
            parent_question_id=question.id,
            user_id=user_id,
            content_md="相似题",
            answer_md="答案",
            explanation_md="解析",
            question_type="solve",
            target_index=target_index,
            difficulty=difficulty,
            validation_status="valid",
            deleted_at=utcnow() if deleted else None,
        )
        session.add(generated)
        session.commit()
        return question.id, generated.id
    finally:
        session.close()


def test_regenerate_enqueues_only_that_segment(client, db):
    student = register_user(client, username="stu_regen")
    headers = auth_headers(student["access_token"])
    question_id, generated_id = _seed_generated(
        db, "stu_regen", target_index=2, difficulty="hard"
    )

    resp = client.post(REGEN.format(generated_id), headers=headers)
    assert resp.status_code == 200, resp.text
    tasks = resp.json()["tasks"]
    assert len(tasks) == 1
    assert tasks[0]["target_index"] == 2
    assert tasks[0]["difficulty"] == "hard"

    session = db()
    try:
        task = session.get(GenerationTask, tasks[0]["task_id"])
        assert task is not None
        assert task.question_id == question_id
        assert task.stage == "quiz"
        assert task.status == "queued"
        assert task.target_index == 2
    finally:
        session.close()

    # 同段已有 active 任务时复用，不重复入队
    again = client.post(REGEN.format(generated_id), headers=headers)
    assert again.status_code == 200
    assert again.json()["tasks"][0]["task_id"] == tasks[0]["task_id"]


def test_regenerate_rejects_foreign_deleted_and_legacy_rows(client, db):
    register_user(client, username="stu_owner")
    other = register_user(client, username="stu_other")
    _, generated_id = _seed_generated(db, "stu_owner", target_index=1)

    foreign = client.post(
        REGEN.format(generated_id), headers=auth_headers(other["access_token"])
    )
    assert foreign.status_code == 404
    assert foreign.json()["detail"]["code"] == "NOT_FOUND"

    deleted_user = register_user(client, username="stu_deleted")
    _, deleted_id = _seed_generated(db, "stu_deleted", target_index=1, deleted=True)
    deleted = client.post(
        REGEN.format(deleted_id), headers=auth_headers(deleted_user["access_token"])
    )
    assert deleted.status_code == 404

    legacy_user = register_user(client, username="stu_legacy")
    _, legacy_id = _seed_generated(db, "stu_legacy", target_index=None)
    legacy = client.post(
        REGEN.format(legacy_id), headers=auth_headers(legacy_user["access_token"])
    )
    assert legacy.status_code == 400
    assert legacy.json()["detail"]["code"] == "VALIDATION_ERROR"


def test_get_generated_question_is_owner_scoped(client, db):
    student = register_user(client, username="stu_get")
    other = register_user(client, username="stu_get_other")
    _, generated_id = _seed_generated(db, "stu_get")

    resp = client.get(
        DETAIL.format(generated_id), headers=auth_headers(student["access_token"])
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["id"] == generated_id
    assert body["content_md"] == "相似题"
    assert body["target_index"] == 2

    foreign = client.get(
        DETAIL.format(generated_id), headers=auth_headers(other["access_token"])
    )
    assert foreign.status_code == 404

    missing = client.get(
        DETAIL.format(999999), headers=auth_headers(student["access_token"])
    )
    assert missing.status_code == 404


def test_parent_deleted_hides_detail_and_regenerate(client, db):
    """05 §5.2：删父题不级联生成题，读/写入口都要自己过滤父题软删。"""
    student = register_user(client, username="stu_parent_del")
    headers = auth_headers(student["access_token"])
    _, generated_id = _seed_generated(
        db, "stu_parent_del", target_index=1, parent_deleted=True
    )

    detail = client.get(DETAIL.format(generated_id), headers=headers)
    assert detail.status_code == 404
    assert detail.json()["detail"]["code"] == "NOT_FOUND"

    regen = client.post(REGEN.format(generated_id), headers=headers)
    assert regen.status_code == 404
    assert regen.json()["detail"]["code"] == "NOT_FOUND"
