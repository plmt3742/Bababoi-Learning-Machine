"""HTTP 安全响应头（#156 / ARTEX L1）。

API 响应统一补安全头；SPA 静态文件由 nginx 同口径补。HSTS 只在 HTTPS 可用后加，
当前 staging 是纯 HTTP，提前下发会被浏览器忽略且可能误导。
"""
from __future__ import annotations

from fastapi import FastAPI, Request, Response

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    # 只锁嵌入与插件，不限制脚本/样式，避免和现有 SPA/KaTeX 的 inline style 冲突。
    "Content-Security-Policy": "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
}


def register_security_headers(app: FastAPI) -> None:
    @app.middleware("http")
    async def add_security_headers(request: Request, call_next) -> Response:
        response = await call_next(request)
        for name, value in SECURITY_HEADERS.items():
            response.headers.setdefault(name, value)
        return response
