"""统一错误信封与错误码。

依据 05 §6.1 / §6.2：响应体固定 `{"detail": {"code", "message", "request_id"}}`，
前端按 `code` 分支，不按 message 匹配。错误码只加不改。
"""
from __future__ import annotations

import logging
from enum import StrEnum

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger(__name__)


class ErrorCode(StrEnum):
    VALIDATION_ERROR = "VALIDATION_ERROR"
    AUTH_INVALID_CREDENTIALS = "AUTH_INVALID_CREDENTIALS"
    AUTH_TOKEN_EXPIRED = "AUTH_TOKEN_EXPIRED"
    AUTH_CSRF_INVALID = "AUTH_CSRF_INVALID"  # #156 P2-15：Cookie 会话的 CSRF/Origin 校验失败（403）
    QUESTION_FORBIDDEN = "QUESTION_FORBIDDEN"
    QUESTION_NOT_FOUND = "QUESTION_NOT_FOUND"
    USERNAME_TAKEN = "USERNAME_TAKEN"
    AUTH_RATE_LIMITED = "AUTH_RATE_LIMITED"  # BE-003 新增：登录失败限流（05 §6.3），与 AI 的 AI_RATE_LIMITED 区分
    UPLOAD_TOO_LARGE = "UPLOAD_TOO_LARGE"
    UPLOAD_UNSUPPORTED_TYPE = "UPLOAD_UNSUPPORTED_TYPE"
    AI_RATE_LIMITED = "AI_RATE_LIMITED"
    AI_PROVIDER_ERROR = "AI_PROVIDER_ERROR"
    AI_TIMEOUT = "AI_TIMEOUT"
    AI_INVALID_OUTPUT = "AI_INVALID_OUTPUT"
    AI_INVALID_KEY = "AI_INVALID_KEY"  # #128：供应商 401/403（Key 无效/过期），前端指引去设置检查
    AI_INVALID_IMAGE = "AI_INVALID_IMAGE"
    VISION_REFRESH_COOLDOWN = "VISION_REFRESH_COOLDOWN"  # BE-024：force_refresh 冷却中（429）
    VISION_QUEUE_FULL = "VISION_QUEUE_FULL"  # 识图队列达到准入上限（429 + Retry-After）
    VISION_PREVIOUS_PENDING = "VISION_PREVIOUS_PENDING"  # 同人已有不同参数的识图任务（429）
    VISION_QUEUE_TIMEOUT = "VISION_QUEUE_TIMEOUT"  # 排队超过上限仍未开始（任务 failed）
    VISION_JOB_NOT_FOUND = "VISION_JOB_NOT_FOUND"  # 任务不存在或不属于本人（404）
    NOT_FOUND = "NOT_FOUND"  # 本 PR 新增：路由未命中，与 QUESTION_NOT_FOUND 区分
    FORBIDDEN = "FORBIDDEN"  # 框架 403（鉴权中间件等），与业务态的 QUESTION_FORBIDDEN 区分
    ACCOUNT_DISABLED = "ACCOUNT_DISABLED"  # ADM-009：账号被管理员禁用（403），所有登录态接口统一挡
    ADMIN_REQUIRED = "ADMIN_REQUIRED"  # ADM-002：非管理员访问 /admin/*（403）；与 FORBIDDEN 区分便于前端跳转
    PASSWORD_CHANGE_REQUIRED = "PASSWORD_CHANGE_REQUIRED"  # BE-030：临时密码未改密，仅放行 /auth/me、/auth/change-password、/auth/logout（403）
    TEMP_PASSWORD_EXPIRED = "TEMP_PASSWORD_EXPIRED"  # BE-030：临时密码过期；登录/业务/改密 403，/auth/me、/auth/logout 放行
    RESET_REQUEST_STATE_INVALID = "RESET_REQUEST_STATE_INVALID"  # BE-030：审批状态非法（重复 approve/reject、对非 approved regenerate），409
    METHOD_NOT_ALLOWED = "METHOD_NOT_ALLOWED"  # 框架 405
    TASK_NOT_FOUND = "TASK_NOT_FOUND"  # 05 §6.2 早有成文，BE-006/007 起初误用了 NOT_FOUND
    GENERATION_QUOTA_EXCEEDED = "GENERATION_QUOTA_EXCEEDED"  # #156 P1-6：24h 生成次数超限（429）
    PRACTICE_DUPLICATE = "PRACTICE_DUPLICATE"  # BE-012：30 秒内同一生成题重复提交（05 §6.4）
    PRACTICE_GRADE_UNAVAILABLE = "PRACTICE_GRADE_UNAVAILABLE"  # 选择题标准答案无法解析：fail-closed，不允许客户端自评（409）
    DRAFT_VERSION_CONFLICT = "DRAFT_VERSION_CONFLICT"  # BE-018：草稿乐观锁冲突（05 §6.5b）
    PASSWORD_CHANGE_CONFLICT = "PASSWORD_CHANGE_CONFLICT"  # #156：并发改密，旧散列已被另一请求改掉（409）
    INTERNAL_ERROR = "INTERNAL_ERROR"


# 框架 HTTPException 的状态码 → 错误码；没列到的走 VALIDATION_ERROR
_HTTP_STATUS_CODES = {
    status.HTTP_404_NOT_FOUND: ErrorCode.NOT_FOUND,
    status.HTTP_405_METHOD_NOT_ALLOWED: ErrorCode.METHOD_NOT_ALLOWED,
    status.HTTP_403_FORBIDDEN: ErrorCode.FORBIDDEN,
}


class ApiError(Exception):
    """业务层抛这个，别抛裸 HTTPException——否则 code 会丢。"""

    def __init__(
        self,
        code: ErrorCode,
        message: str,
        http_status: int,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.http_status = http_status
        # 429 的 Retry-After 这类响应头跟着异常走，handler 统一写回
        self.headers = headers or {}


def _body(request: Request, code: ErrorCode, message: str) -> dict:
    return {
        "detail": {
            "code": str(code),
            "message": message,
            "request_id": getattr(request.state, "request_id", ""),
        }
    }


def _http_status_to_code(status_code: int) -> ErrorCode:
    """框架 HTTPException 的状态码翻译成错误码。"""
    if status_code in _HTTP_STATUS_CODES:
        return _HTTP_STATUS_CODES[status_code]
    if status_code >= status.HTTP_500_INTERNAL_SERVER_ERROR:
        return ErrorCode.INTERNAL_ERROR
    return ErrorCode.VALIDATION_ERROR


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def handle_api_error(request: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse(
            _body(request, exc.code, exc.message),
            status_code=exc.http_status,
            headers=exc.headers or None,
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        first = exc.errors()[0] if exc.errors() else {}
        field = ".".join(str(part) for part in first.get("loc", ()))
        return JSONResponse(
            _body(
                request,
                ErrorCode.VALIDATION_ERROR,
                f"{field}: {first.get('msg', '参数校验失败')}",
            ),
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_error(
        request: Request, exc: StarletteHTTPException
    ) -> JSONResponse:
        # 框架错误也走同一信封，避免前端拿到两种形状。
        # 按状态码分派而不是统统塞进 VALIDATION_ERROR：405 被当成「参数错」
        # 会让前端去检查表单字段，而真正的问题是方法用错了（13号 §4.8）
        code = _http_status_to_code(exc.status_code)
        return JSONResponse(
            _body(request, code, str(exc.detail)),
            status_code=exc.status_code,
        )

    @app.exception_handler(UnicodeEncodeError)
    async def handle_invalid_unicode(
        request: Request, exc: UnicodeEncodeError
    ) -> JSONResponse:
        # 兜底：schema 已对已知入口做 UTF-8 可编码性校验；其他自由文本字段若带
        # 孤立 surrogate，会到 SQLite 绑定/日志编码时才炸——按入参错误返回 400，
        # 不再落成 500（#156 / ARTEX #23/#24）。
        logger.warning(
            "非法 Unicode 入参 rid=%s path=%s：%s",
            getattr(request.state, "request_id", ""),
            request.url.path,
            exc,
        )
        return JSONResponse(
            _body(
                request,
                ErrorCode.VALIDATION_ERROR,
                "输入包含无法编码的 Unicode 字符",
            ),
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    @app.exception_handler(Exception)
    async def handle_unexpected(request: Request, exc: Exception) -> JSONResponse:
        # 不暴露堆栈（05 §9.4）；但堆栈必须进日志，否则 500 只有一句
        # 「服务内部错误」，request_id 拿不到任何线索（13号 §4.7）
        logger.exception(
            "未预期异常 rid=%s path=%s",
            getattr(request.state, "request_id", ""),
            request.url.path,
        )
        return JSONResponse(
            _body(request, ErrorCode.INTERNAL_ERROR, "服务内部错误"),
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
