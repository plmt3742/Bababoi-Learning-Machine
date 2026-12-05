"""BE-012 契约：POST/GET /practice-records + 防重复窗口。"""
from __future__ import annotations

from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.db.base import utcnow
from app.models import GeneratedQuestion, PracticeRecord, Question
from app.utils.choice_answer import parse_choice_answer
from tests.conftest import auth_headers, register_user


@pytest.fixture()
def user(client: TestClient) -> tuple[str, int]:
    data = register_user(client)
    return data["access_token"], data["user"]["id"]


@pytest.fixture()
def generated_question(db, user) -> GeneratedQuestion:
    _, user_id = user
    with db() as s:
        gq = GeneratedQuestion(
            parent_question_id=1,
            user_id=user_id,
            content_md="求 $g(x)=x^3-3x$ 的单调区间。",
            answer_md="增区间 $(-\\infty,-1)\\cup(1,+\\infty)$",
            explanation_md="求导即可。",
            question_type="solve",
        )
        # parent_question_id 有 FK，先补一道原题
        s.add(
            Question(
                user_id=user_id,
                subject="数学",
                content_md="f(x)=x³-3x 的极大值点是？",
                question_type="solve",
            )
        )
        s.flush()
        gq.parent_question_id = s.scalars(select(Question.id)).first()
        s.add(gq)
        s.commit()
        return gq


def _post(client, token, **overrides) -> dict:
    body = {
        "generated_question_id": 1,
        "user_answer": "增(-∞,-1)∪(1,+∞)，减(-1,1)",
        "is_correct": True,
        "duration_seconds": 45,
    }
    body.update(overrides)
    return client.post("/api/v1/practice-records", json=body, headers=auth_headers(token))


def _create_choice_generated(db, user, answer_md: str) -> int:
    _, user_id = user
    with db() as s:
        parent = Question(
            user_id=user_id,
            subject="数学",
            content_md="1+1=?",
            question_type="choice",
            options=[
                {"label": "A", "text": "1"},
                {"label": "B", "text": "2"},
            ],
        )
        s.add(parent)
        s.flush()
        gq = GeneratedQuestion(
            parent_question_id=parent.id,
            user_id=user_id,
            content_md="2+2=?",
            answer_md=answer_md,
            explanation_md="",
            question_type="choice",
            options=[
                {"label": "A", "text": "3"},
                {"label": "B", "text": "4"},
            ],
        )
        s.add(gq)
        s.commit()
        return gq.id


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("选 B", "B"),
        ("选项B", "B"),
        ("选项 B", "B"),
        ("答案：C", "C"),
        ("答案是：C", "C"),
        ("答案是C", "C"),
        ("**D**", "D"),
        ("（B）", "B"),
        ("D（$1$）", "D"),
        ("A（$\\frac{\\sqrt{\\pi}}{4}$）", "A"),
        ("(A) $\\frac{\\sqrt{\\pi}}{4}$", "A"),
        ("b", "B"),
        ("b（1）", "B"),
        ("因为 A 正确", None),
        ("\\frac{1}{2}", None),
    ],
)
def test_parse_choice_answer(raw: str, expected: str | None) -> None:
    assert parse_choice_answer(raw) == expected


def test_create_and_get_record(client, db, user, generated_question) -> None:
    token, _ = user
    resp = _post(client, token)
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["generated_question_id"] == generated_question.id
    assert body["is_correct"] is True
    assert body["grading_source"] == "client"
    assert body["duration_seconds"] == 45
    assert body["error_reason"] is None

    page = client.get(
        "/api/v1/practice-records",
        params={"generated_question_id": generated_question.id},
        headers=auth_headers(token),
    ).json()
    assert page["total"] == 1
    assert page["items"][0]["id"] == body["id"]


def test_duplicate_within_window_rejected(client, db, user, generated_question) -> None:
    """同用户+同生成题，30 秒内重复提交 → 409 PRACTICE_DUPLICATE。"""
    token, _ = user
    assert _post(client, token).status_code == 201
    resp = _post(client, token, duration_seconds=52)  # 只有时长不同，仍算重复
    assert resp.status_code == 409
    assert resp.json()["detail"]["code"] == "PRACTICE_DUPLICATE"


def test_repeat_after_window_allowed(client, db, user, generated_question) -> None:
    """窗口外的重练是正常使用：人工把上一条挪出 30 秒窗口再提交应成功。"""
    token, user_id = user
    assert _post(client, token).status_code == 201
    with db() as s:
        record = s.get(PracticeRecord, 1)
        record.created_at = utcnow() - timedelta(seconds=120)
        s.commit()
    resp = _post(client, token, duration_seconds=80)
    assert resp.status_code == 201, resp.text
    with db() as s:
        assert (
            s.scalar(select(PracticeRecord.id).where(PracticeRecord.user_id == user_id))
            is not None
        )


def test_different_answer_within_window_still_duplicate(client, db, user, generated_question) -> None:
    """去重不再看答案内容：改一个空格/换个答案也还是重复点击（防刷练习次数）。"""
    token, _ = user
    assert _post(client, token).status_code == 201
    for answer in ("42", "42 ", "答错了"):
        resp = _post(client, token, user_answer=answer)
        assert resp.status_code == 409, f"user_answer={answer!r} 被当成新记录：{resp.status_code}"


def test_cannot_record_on_other_users_generated(client, db, generated_question) -> None:
    """b 对 a 的生成题提交 → 404（不区分不存在/越权，防枚举）。"""
    token_b = register_user(client, username="other_user")["access_token"]
    resp = _post(client, token_b)
    assert resp.status_code == 404
    assert resp.json()["detail"]["code"] == "NOT_FOUND"


def test_duration_out_of_range_rejected(client, db, user, generated_question) -> None:
    token, _ = user
    assert _post(client, token, duration_seconds=3601).status_code == 400
    assert _post(client, token, duration_seconds=-1).status_code == 400


def test_records_isolated_between_users(client, db, user, generated_question) -> None:
    token, _ = user
    assert _post(client, token).status_code == 201
    token_b = register_user(client, username="viewer_user")["access_token"]
    page = client.get("/api/v1/practice-records", headers=auth_headers(token_b)).json()
    assert page["total"] == 0


def test_practice_does_not_change_mastery_status(client, db, user, generated_question) -> None:
    """确认单 B-5 的另一半：答对也不自动升掌握状态，前端要改就 PATCH /questions/{id}。"""
    token, _ = user
    qid = generated_question.parent_question_id
    assert _post(client, token, is_correct=True).status_code == 201
    detail = client.get(f"/api/v1/questions/{qid}", headers=auth_headers(token)).json()
    assert detail["mastery_status"] == "unmastered"


def test_record_on_regenerated_old_question_is_gone(client, db, user, generated_question) -> None:
    """整组重生成会软删旧题（BE-006/007 的替换语义），对旧题补交应当 404。"""
    token, _ = user
    with db() as s:
        # fixture 给的是游离对象，直接改它不会落库——要在本次 session 里重新取
        s.get(GeneratedQuestion, generated_question.id).deleted_at = utcnow()
        s.commit()
    resp = _post(client, token)
    assert resp.status_code == 404
    assert resp.json()["detail"]["code"] == "NOT_FOUND"


def test_choice_grade_overrides_client_claim(client, db, user) -> None:
    """#156 P2-16：选择题按标准答案判定，学生自报的 is_correct 会被覆写。"""
    token, user_id = user
    with db() as s:
        parent = Question(
            user_id=user_id,
            subject="数学",
            content_md="1+1=?",
            question_type="choice",
            options=[
                {"label": "A", "text": "1"},
                {"label": "B", "text": "2"},
            ],
        )
        s.add(parent)
        s.flush()
        gq = GeneratedQuestion(
            parent_question_id=parent.id,
            user_id=user_id,
            content_md="2+2=?",
            answer_md="选 B",
            explanation_md="",
            question_type="choice",
            options=[
                {"label": "A", "text": "3"},
                {"label": "B", "text": "4"},
            ],
        )
        s.add(gq)
        s.commit()
        gq_id = gq.id

    resp = _post(
        client,
        token,
        generated_question_id=gq_id,
        user_answer="A",
        is_correct=True,
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["is_correct"] is False
    assert body["grading_source"] == "server"


    assert body["is_correct"] is False
    assert body["grading_source"] == "server"


def test_choice_grade_normalizes_wrapped_answer(client, db, user) -> None:
    """带全角/半角括号或公式包裹的答案也要能判分，不能退回客户端自评。"""
    token, _ = user
    gq_id = _create_choice_generated(db, user, answer_md="（B）")

    resp = _post(client, token, generated_question_id=gq_id, user_answer="A", is_correct=True)
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["is_correct"] is False
    assert body["grading_source"] == "server"


def test_choice_grade_fails_closed_on_unparseable_answer(client, db, user) -> None:
    """标准答案解析不出来时拒绝判分，不能接受客户端自报的 is_correct。"""
    token, _ = user
    gq_id = _create_choice_generated(db, user, answer_md="见解析")

    resp = _post(client, token, generated_question_id=gq_id, user_answer="A", is_correct=True)
    assert resp.status_code == 409, resp.text
    assert resp.json()["detail"]["code"] == "PRACTICE_GRADE_UNAVAILABLE"
    with db() as s:
        assert s.scalar(select(PracticeRecord.id)) is None


def test_error_reason_is_optional_and_validated(client, db, user, generated_question) -> None:
    """#127：错因标签只接受四个枚举值，缺省 NULL，非法值按校验错误拒绝。"""
    token, _ = user
    first = _post(client, token, is_correct=False, error_reason="stuck")
    assert first.status_code == 201, first.text
    assert first.json()["error_reason"] == "stuck"

    invalid = _post(
        client,
        token,
        is_correct=False,
        error_reason="too_hard",
        user_answer="另一份作答",
    )
    assert invalid.status_code == 400, invalid.text
    assert invalid.json()["detail"]["code"] == "VALIDATION_ERROR"
