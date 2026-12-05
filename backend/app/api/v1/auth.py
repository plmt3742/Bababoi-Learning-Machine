"""认证路由（05 §6.3）：register / login / logout / change-password / me，都是薄壳。"""
from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from app.api.v1.deps import exempt_password_gate, exempt_temp_expiry, get_current_user
from app.core.config import settings
from app.core.security import create_access_token
from app.core.session import clear_session_cookie, set_session_cookie
from app.db.session import get_session
from app.models import User
from app.schemas.auth import (
    ChangePasswordRequest,
    LoginRequest,
    PasswordResetSubmitRequest,
    PasswordResetSubmitResponse,
    RegisterRequest,
    TokenResponse,
    UserResponse,
)
from app.services import auth_service, password_reset_service
from app.utils.client_ip import client_ip


def _token_response(response: Response, user: User) -> TokenResponse:
    # P1-7：角色决定 TTL——admin 即使走学生端登录也只有 8h，不再绕过管理端策略。
    hours = settings.admin_token_expire_hours if user.role == "admin" else None
    token = create_access_token(user.id, user.token_version, expires_hours=hours)
    max_age = hours * 3600 if hours is not None else settings.access_token_expire_days * 86_400
    set_session_cookie(response, token, max_age)
    response.headers["Cache-Control"] = "no-store"
    return TokenResponse(
        user=UserResponse.model_validate(user),
        must_change_password=user.must_change_password,
    )


router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", response_model=TokenResponse)
def register(
    data: RegisterRequest,
    request: Request,
    response: Response,
    session: Session = Depends(get_session),
) -> TokenResponse:
    return _token_response(
        response, auth_service.register(session, data, client_ip(request))
    )


@router.post("/login", response_model=TokenResponse)
def login(
    data: LoginRequest,
    request: Request,
    response: Response,
    session: Session = Depends(get_session),
) -> TokenResponse:
    user = auth_service.login(session, client_ip(request), data.username, data.password)
    return _token_response(response, user)


@router.post(
    "/password-reset-requests",
    status_code=202,
    response_model=PasswordResetSubmitResponse,
)
def submit_password_reset_request(
    data: PasswordResetSubmitRequest,
    request: Request,
    session: Session = Depends(get_session),
) -> PasswordResetSubmitResponse:
    """BE-030：公开密码申请。无论账号是否存在，响应固定 202（防枚举）。"""
    password_reset_service.submit(session, data, client_ip(request), request)
    return PasswordResetSubmitResponse(message="如果账号存在，申请已提交")


@router.post("/logout", status_code=204)
@exempt_password_gate
@exempt_temp_expiry
def logout(response: Response, user: User = Depends(get_current_user)) -> None:
    """登出只清当前浏览器的会话 Cookie，服务端**不吊销**（定案单 2026-11-21 §3）。

    token_version 是"整账号作废"的粗粒度开关：登出若也 +1，手机上点一下退出，
    电脑会跟着掉线。要"只失效当前设备"得加 jti + 黑名单，属 P2。
    """
    clear_session_cookie(response)


@router.post("/change-password", status_code=204)
@exempt_password_gate
def change_password(
    body: ChangePasswordRequest,
    response: Response,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> None:
    """凭旧密码改密（BE-029）：成功后版本 +1，所有设备（含当前）需重新登录。"""
    auth_service.change_password(session, user, body.current_password, body.new_password)
    clear_session_cookie(response)


@router.get("/me", response_model=UserResponse)
@exempt_password_gate
@exempt_temp_expiry
def me(user: User = Depends(get_current_user)) -> UserResponse:
    return UserResponse.model_validate(user)
