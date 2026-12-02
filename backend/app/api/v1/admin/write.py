"""管理端写操作（BE-030 密码申请审批起步）。

放独立模块而不是塞进 `read.py`：`read.py` 承诺只读，写端点混进去会让审计/事务
规则难以核对。新的写端点都加进这里，由 `admin/__init__.py` 挂到 require_admin 父路由。
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from app.api.v1.deps import get_current_user
from app.db.session import get_session
from app.models import User
from app.schemas.admin import (
    ApprovePasswordRequest,
    PasswordApproveResult,
    PasswordRejectResult,
    RejectPasswordRequest,
)
from app.services import admin_serializers, password_reset_service
from app.utils.admin_time import to_display

router = APIRouter()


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
        verified=body.verified,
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
