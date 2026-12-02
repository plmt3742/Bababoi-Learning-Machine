"""管理端写操作（ADM-006 / ADM-010）。

每个写操作都要求「业务修改 + 审计」同一事务提交；审计失败则整笔回滚。
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.api.v1.deps import require_admin
from app.core.errors import ApiError, ErrorCode
from app.db.base import utcnow
from app.db.session import get_session
from app.models import Question, User
from app.schemas.admin import QuestionModerationRequest, QuestionModerationResult
from app.services import admin_serializers, audit_service

router = APIRouter()


def _require_reason(reason: str | None, action: str) -> str:
    text = (reason or "").strip()
    if len(text) < 4:
        raise ApiError(
            ErrorCode.VALIDATION_ERROR, f"{action}需要填写至少 4 个字符的原因", 400
        )
    return text


@router.post(
    "/questions/{question_id}/moderation", response_model=QuestionModerationResult
)
def moderate_question(
    question_id: int,
    body: QuestionModerationRequest,
    request: Request,
    actor: User = Depends(require_admin),
    session: Session = Depends(get_session),
) -> QuestionModerationResult:
    question = session.get(Question, question_id)
    if question is None or question.deleted_at is not None:
        raise ApiError(ErrorCode.NOT_FOUND, "错题不存在", 404)
    if body.hidden is None and body.flagged is None:
        raise ApiError(ErrorCode.VALIDATION_ERROR, "没有指定要修改的状态", 400)

    before = {
        "hidden": question.status == "hidden",
        "flagged": question.flagged_at is not None,
    }
    action = ""
    reason: str | None = None
    if body.hidden is not None:
        action = "question.hide" if body.hidden else "question.restore"
        if body.hidden:
            reason = _require_reason(body.reason, "隐藏")
            question.status = "hidden"
            question.hidden_at = utcnow()
            question.hidden_reason = reason
        else:
            question.status = "confirmed"
            question.hidden_at = None
            question.hidden_reason = None
    if body.flagged is not None:
        action = "question.flag" if body.flagged else "question.unflag"
        if body.flagged:
            reason = _require_reason(body.reason, "标记")
            question.flagged_at = utcnow()
            question.flag_reason = reason
        else:
            question.flagged_at = None
            question.flag_reason = None

    after = {
        "hidden": question.status == "hidden",
        "flagged": question.flagged_at is not None,
    }
    audit = audit_service.record(
        session,
        action=action,
        request=request,
        actor=actor,
        target_type="question",
        target_id=question.id,
        target_label=" ".join(question.content_md.split())[:80],
        target_owner_id=question.user_id,
        before=before,
        after=after,
        reason=reason,
    )
    session.commit()
    session.refresh(question)
    return QuestionModerationResult(
        question=admin_serializers.build_questions(session, [question])[0],
        audit_id=audit.id,
    )
