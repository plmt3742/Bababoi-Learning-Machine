"""会话 Cookie 与 CSRF 防护（#156 P2-15 方案 B）。

JWT 只进 HttpOnly Cookie，前端 JS 读不到；CSRF 用双提交 Cookie：
同源页面能读到 `bababoi_csrf` 并放进 `X-CSRF-Token`，跨站页面读不到也别想伪造。
`SameSite=Lax` 挡住跨站携带，Origin 白名单再挡一层登录 CSRF。
"""
from __future__ import annotations

import secrets
from urllib.parse import urlsplit

from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.responses import JSONResponse

from app.core.config import settings
from app.core.errors import ApiError, ErrorCode

SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
CSRF_HEADER = "X-CSRF-Token"
_CSRF_MAX_AGE_S = 7 * 86_400


def session_token(request: Request) -> str | None:
    return request.cookies.get(settings.session_cookie_name)


def set_session_cookie(response: Response, token: str, max_age_s: int) -> None:
    response.set_cookie(
        settings.session_cookie_name,
        token,
        max_age=max_age_s,
        httponly=True,
        samesite="lax",
        secure=settings.session_cookie_secure,
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(settings.session_cookie_name, path="/")


def _set_csrf_cookie(response: Response, value: str) -> None:
    response.set_cookie(
        settings.csrf_cookie_name,
        value,
        max_age=_CSRF_MAX_AGE_S,
        httponly=False,
        samesite="lax",
        secure=settings.session_cookie_secure,
        path="/",
    )


def verify_csrf(request: Request) -> None:
    """Cookie 认证的非安全方法必须带与 Cookie 一致的 CSRF 头。"""
    if request.method in SAFE_METHODS:
        return
    cookie = request.cookies.get(settings.csrf_cookie_name)
    header = request.headers.get(CSRF_HEADER)
    if not cookie or not header or not secrets.compare_digest(cookie, header):
        raise ApiError(
            ErrorCode.AUTH_CSRF_INVALID, "页面会话已失效，请刷新后重试", 403
        )


def origin_allowed(request: Request, origin: str) -> bool:
    if origin in settings.cors_origins:
        return True
    parsed = urlsplit(origin)
    return bool(parsed.netloc) and parsed.netloc == request.headers.get("host", "")


def _blocked_body(request: Request) -> dict:
    return {
        "detail": {
            "code": str(ErrorCode.AUTH_CSRF_INVALID),
            "message": "跨站请求已拦截",
            "request_id": getattr(request.state, "request_id", ""),
        }
    }


class SessionCookieMiddleware(BaseHTTPMiddleware):
    """保证每个响应都有 CSRF Cookie，并在入口拦截跨站非安全请求。"""

    async def dispatch(
        self, request: Request, call_next: RequestResponseEndpoint
    ) -> Response:
        if request.method not in SAFE_METHODS:
            origin = request.headers.get("origin")
            if origin and not origin_allowed(request, origin):
                return JSONResponse(_blocked_body(request), status_code=403)

        response = await call_next(request)
        if settings.csrf_cookie_name not in request.cookies:
            _set_csrf_cookie(response, secrets.token_urlsafe(32))
        return response
