"""管理端写操作（ADM-006 内容治理 / BE-030 密码申请审批）。

每个写操作都要求「业务修改 + 审计」同一事务提交；审计失败则整笔回滚。
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.orm import Session

from app.api.v1.deps import get_current_user, require_admin
from app.core.errors import ApiError, ErrorCode
from app.db.base import utcnow
from app.db.session import get_session
from app.models import Question, User
from app.schemas.admin import (
    AiLogRawRequest,
    AiLogRawResult,
    AlertAckRequest,
    AlertItem,
    ApprovePasswordRequest,
    ForceLogoutResult,
    PasswordApproveResult,
    PasswordRejectResult,
    QuestionModerationRequest,
    QuestionModerationResult,
    RejectPasswordRequest,
    TaskMutationResult,
    UserStatusRequest,
    UserStatusResult,
)
from app.services import (
    admin_serializers,
    admin_write_service,
    audit_service,
    password_reset_service,
)
from app.utils.admin_time import to_display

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
    owner = session.get(User, question.user_id)
    owner_name = owner.username if owner is not None else ""
    return QuestionModerationResult(
        question=admin_serializers.build_questions(session, [(question, owner_name)])[0],
        audit_id=audit.id,
    )


@router.post(
    "/password-requests/{request_id}/approve",
    response_model=PasswordApproveResult,
)
def approve_password_request(
    request_id: int,
    body: ApprovePasswordRequest,
    response: Response,
    request: Request,
    admin: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> PasswordApproveResult:
    row, temp_password, expires, audit_id = password_reset_service.approve(
        session,
        admin,
        request_id,
        reason=body.reason,
        admin_confirmed=body.admin_confirmed,
        delivery_channel=body.delivery_channel,
        request=request,
    )
    response.headers["Cache-Control"] = "no-store"
    return PasswordApproveResult(
        request=admin_serializers.build_password_request(session, row),
        temporary_password=temp_password,
        must_change_password=True,
        expires_at=to_display(expires, seconds=False) or "",
        audit_id=audit_id,
    )


@router.post(
    "/password-requests/{request_id}/reject",
    response_model=PasswordRejectResult,
)
def reject_password_request(
    request_id: int,
    body: RejectPasswordRequest,
    request: Request,
    admin: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> PasswordRejectResult:
    row, audit_id = password_reset_service.reject(
        session, admin, request_id, reason=body.reason, request=request
    )
    return PasswordRejectResult(
        request=admin_serializers.build_password_request(session, row),
        audit_id=audit_id,
    )


@router.post(
    "/password-requests/{request_id}/regenerate-temp-password",
    response_model=PasswordApproveResult,
)
def regenerate_temp_password(
    request_id: int,
    response: Response,
    request: Request,
    admin: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> PasswordApproveResult:
    row, temp_password, expires, audit_id = password_reset_service.regenerate(
        session, admin, request_id, request=request
    )
    response.headers["Cache-Control"] = "no-store"
    return PasswordApproveResult(
        request=admin_serializers.build_password_request(session, row),
        temporary_password=temp_password,
        must_change_password=True,
        expires_at=to_display(expires, seconds=False) or "",
        audit_id=audit_id,
    )


# --- 用户（ADM-005 / ADM-012） ----------------------------------------------


@router.post("/users/{user_id}/status", response_model=UserStatusResult)
def set_user_status(
    user_id: int,
    body: UserStatusRequest,
    request: Request,
    admin: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> UserStatusResult:
    user, audit_id = admin_write_service.set_user_status(
        session, admin, user_id, body, request=request
    )
    return UserStatusResult(user=user, audit_id=audit_id)


@router.post("/users/{user_id}/force-logout", response_model=ForceLogoutResult)
def force_logout_user(
    user_id: int,
    request: Request,
    admin: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> ForceLogoutResult:
    audit_id = admin_write_service.force_logout(
        session, admin, user_id, request=request
    )
    return ForceLogoutResult(audit_id=audit_id)


# --- 任务（ADM-007） --------------------------------------------------------


@router.post("/tasks/{task_id}/retry", response_model=TaskMutationResult)
def retry_task(
    task_id: int,
    request: Request,
    admin: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> TaskMutationResult:
    task, audit_id = admin_write_service.retry_task(
        session, admin, task_id, request=request
    )
    return TaskMutationResult(task=task, audit_id=audit_id)


@router.post("/tasks/{task_id}/cancel", response_model=TaskMutationResult)
def cancel_task(
    task_id: int,
    request: Request,
    admin: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> TaskMutationResult:
    task, audit_id = admin_write_service.cancel_task(
        session, admin, task_id, request=request
    )
    return TaskMutationResult(task=task, audit_id=audit_id)


# --- AI 日志（ADM-007） -----------------------------------------------------


@router.post("/ai-logs/{log_id}/raw", response_model=AiLogRawResult)
def reveal_ai_log_raw(
    log_id: int,
    body: AiLogRawRequest,
    response: Response,
    request: Request,
    admin: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> AiLogRawResult:
    raw, truncated, audit_id = admin_write_service.reveal_ai_log_raw(
        session, admin, log_id, body, request=request
    )
    response.headers["Cache-Control"] = "no-store"
    return AiLogRawResult(raw=raw, truncated=truncated, audit_id=audit_id)


# --- 审计导出（ADM-008） ----------------------------------------------------


@router.get(
    "/audit/export.csv",
    response_class=Response,
    responses={
        200: {
            "description": "UTF-8 BOM CSV，最多 1000 行",
            "content": {
                "text/csv": {"schema": {"type": "string", "format": "binary"}}
            },
            "headers": {
                "X-Total-Count": {
                    "description": "匹配总数（截断前）",
                    "schema": {"type": "integer"},
                },
                "X-Truncated": {
                    "description": "是否截断到 1000 行",
                    "schema": {"type": "string", "enum": ["true", "false"]},
                },
                "Content-Disposition": {
                    "description": "附件文件名",
                    "schema": {"type": "string"},
                },
            },
        }
    },
)
def export_audit_csv(
    request: Request,
    q: str | None = Query(default=None, max_length=64),
    result: Literal["success", "failed", "all"] = "all",
    admin: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> Response:
    text, count, total = admin_write_service.export_audit(
        session, admin, q, result, request=request
    )
    filename = f"audit-{utcnow().strftime('%Y%m%d-%H%M')}.csv"
    return Response(
        content=text.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
            "X-Total-Count": str(total),
            "X-Truncated": "true" if total > count else "false",
        },
    )


# --- 告警确认（ADM-011） ----------------------------------------------------


@router.post("/alerts/{alert_key}/ack", response_model=AlertItem)
def ack_alert(
    alert_key: str,
    request: Request,
    body: AlertAckRequest | None = None,
    admin: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> AlertItem:
    return admin_write_service.ack_alert(
        session, admin, alert_key, note=body.note if body else None, request=request
    )


@router.post("/alerts/{alert_key}/unack", status_code=204)
def unack_alert(
    alert_key: str,
    request: Request,
    admin: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> Response:
    admin_write_service.unack_alert(session, admin, alert_key, request=request)
    return Response(status_code=204)
