from __future__ import annotations

from types import SimpleNamespace

from app.ai.validator import AnalysisResult
from app.services import task_worker
from tests.conftest import auth_headers, register_user


def _solve_payload(subject: str, content: str = "求函数 $f(x)=x^2$ 的极小值。") -> dict:
    return {
        "subject": subject,
        "content_md": content,
        "question_type": "solve",
        "answer_md": "$0$",
    }


def _subjects(client, token: str) -> dict[str, dict]:
    resp = client.get("/api/v1/subjects", headers=auth_headers(token))
    assert resp.status_code == 200, resp.text
    return {item["name"]: item for item in resp.json()["items"]}


def test_subjects_crud_and_delete_moves_questions_to_uncategorized(client) -> None:
    token = register_user(client)["access_token"]
    created = client.post(
        "/api/v1/questions",
        json=_solve_payload("高等数学"),
        headers=auth_headers(token),
    )
    assert created.status_code == 200, created.text
    question_id = created.json()["question"]["id"]

    listed = _subjects(client, token)
    assert listed["高等数学"]["question_count"] == 1
    assert listed["待分类"]["system"] is True

    made = client.post(
        "/api/v1/subjects", json={"name": "数据结构"}, headers=auth_headers(token)
    )
    assert made.status_code == 200, made.text
    assert made.json()["question_count"] == 0
    assert made.json()["system"] is False

    duplicate = client.post(
        "/api/v1/subjects", json={"name": "数据结构"}, headers=auth_headers(token)
    )
    assert duplicate.status_code == 409

    reserved = client.post(
        "/api/v1/subjects", json={"name": "待分类"}, headers=auth_headers(token)
    )
    assert reserved.status_code == 400

    deleted = client.delete(
        "/api/v1/subjects/高等数学", headers=auth_headers(token)
    )
    assert deleted.status_code == 200, deleted.text
    assert deleted.json() == {"moved": 1}

    detail = client.get(f"/api/v1/questions/{question_id}", headers=auth_headers(token))
    assert detail.json()["subject"] == "待分类"
    after = _subjects(client, token)
    assert "高等数学" not in after
    assert after["待分类"]["question_count"] == 1

    again = client.delete("/api/v1/subjects/高等数学", headers=auth_headers(token))
    assert again.status_code == 404

    system_delete = client.delete("/api/v1/subjects/待分类", headers=auth_headers(token))
    assert system_delete.status_code == 400


def test_analysis_assigns_new_subject_and_creates_book(client, db) -> None:
    token = register_user(client)["access_token"]
    pending = client.post(
        "/api/v1/questions",
        json=_solve_payload("待分析"),
        headers=auth_headers(token),
    )
    assert pending.status_code == 200, pending.text
    question_id = pending.json()["question"]["id"]
    task_id = pending.json()["task_id"]

    result = AnalysisResult(
        topic_type="导数与极值",
        subject="数学分析",
        difficulty="medium",
        knowledge_points=["导数"],
        error_reasons=[],
        answer_md="$0$",
        explanation_md="令导数为零。",
        solution_summary="求导后判断符号。",
    )
    task_worker._apply_analysis(db, task_id, SimpleNamespace(value=result))

    detail = client.get(f"/api/v1/questions/{question_id}", headers=auth_headers(token))
    assert detail.json()["subject"] == "数学分析"
    listed = _subjects(client, token)
    assert listed["数学分析"]["question_count"] == 1
    assert listed["数学分析"]["system"] is False


def test_analysis_does_not_override_user_chosen_subject(client, db) -> None:
    token = register_user(client)["access_token"]
    chosen = client.post(
        "/api/v1/questions",
        json=_solve_payload("线性代数"),
        headers=auth_headers(token),
    )
    assert chosen.status_code == 200, chosen.text
    question_id = chosen.json()["question"]["id"]

    result = AnalysisResult(
        topic_type="矩阵",
        subject="数学分析",
        difficulty="easy",
        knowledge_points=["矩阵"],
        error_reasons=[],
        answer_md="$1$",
        explanation_md="略。",
        solution_summary="略。",
    )
    task_worker._apply_analysis(db, chosen.json()["task_id"], SimpleNamespace(value=result))

    detail = client.get(f"/api/v1/questions/{question_id}", headers=auth_headers(token))
    assert detail.json()["subject"] == "线性代数"
    listed = _subjects(client, token)
    assert "数学分析" not in listed
