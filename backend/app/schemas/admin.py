"""管理端请求/响应结构（ADM-002 起）。

命名按 `admin/src/types.ts` 原样落地：
- `AdminProfile`、概览 `stats` 内部计数、列表分页 `page_size` 是 snake_case；
- 其余列表 DTO 是 camelCase（前端 10k 行已按此写完），用别名生成器在出口转换。
后端内部一律 snake_case，别名只存在于 Pydantic 边界。
"""
from __future__ import annotations

from typing import Any, Generic, Literal, TypeVar

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from pydantic.alias_generators import to_camel

from app.models import User
from app.schemas.text import Utf8Text

T = TypeVar("T")


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class AdminProfile(BaseModel):
    id: int
    username: str
    email: str
    role: str
    must_change_password: bool


class AdminLoginRequest(BaseModel):
    username: Utf8Text
    password: str


class AdminTokenResponse(BaseModel):
    """管理端登录响应：token 只进 HttpOnly Cookie（#156 P2-15）。"""

    user: AdminProfile


def profile_from_user(user: User) -> AdminProfile:
    # 前端把 email 当 string 用；库里可空，出口统一空串，避免前端 .trim() 崩
    return AdminProfile(
        id=user.id,
        username=user.username,
        email=user.email or "",
        role=user.role,
        must_change_password=user.must_change_password,
    )


class Page(BaseModel, Generic[T]):  # noqa: UP046 - pydantic 泛型用 Generic[T] 更稳
    items: list[T]
    total: int
    page: int
    page_size: int


# --- 用户 -------------------------------------------------------------------


class AdminUser(CamelModel):
    id: int
    username: str
    email: str
    status: str  # active | disabled
    role: str
    questions: int
    generated: int
    practice: int
    last_login: str | None
    created_at: str
    has_personal_key: bool
    provider: str | None
    model: str | None
    key_last4: str | None
    pending_password_requests: int
    disabled_at: str | None
    disabled_reason: str | None


# --- 密码申请 ---------------------------------------------------------------


class PasswordRequest(CamelModel):
    id: int
    username: str
    email: str | None  # 学生提交的邮箱
    registered_email: str
    email_matches: bool
    account_status: str
    reason: str
    status: str
    submitted_at: str
    reviewed_by: str | None
    reviewed_at: str | None
    review_note: str | None
    ip: str
    expires_at: str | None
    delivery_channel: str | None
    must_change_password: bool
    # BE-030：学生用临时密码成功改密后回写；前端据此判断「申请是否已兑现」
    used_at: str | None


# --- 内容治理 ---------------------------------------------------------------


class AdminGeneratedQuestion(CamelModel):
    id: int
    content_md: str
    answer_md: str | None
    explanation_md: str | None
    question_type: str | None
    difficulty: str | None
    target_index: int | None
    validation_status: str
    validation_score: float | None = None
    model: str | None
    prompt_version: str | None


class AdminQuestion(CamelModel):
    id: int
    excerpt: str
    username: str
    subject: str
    type: str
    status: str  # active | hidden
    flagged: bool
    flag_reason: str | None
    created_at: str
    generated: int
    practice: int
    analysis: str
    has_image: bool


class QuestionModerationRequest(BaseModel):
    hidden: bool | None = None
    flagged: bool | None = None
    reason: str | None = None


class QuestionModerationResult(BaseModel):
    question: AdminQuestion
    audit_id: int


# --- 密码申请写操作 ---------------------------------------------------------


class ApprovePasswordRequest(BaseModel):
    """审批通过：核验说明必填、需显式确认已核验身份（前端已要求勾选）。

    `admin_confirmed` 会写入审计（#156 P1-14）：旧字段 `verified` 只在请求期判断，
    审计无法回答“谁声明已核验”。`delivery_channel` 与前端下拉一致。
    """

    reason: str = Field(min_length=4, max_length=255)
    admin_confirmed: bool = False
    delivery_channel: Literal["wechat", "phone", "email", "other"] = "wechat"


class RejectPasswordRequest(BaseModel):
    reason: str = Field(min_length=4, max_length=255)


class PasswordApproveResult(BaseModel):
    """通过/重发响应：临时密码只在这里出现一次（前端 `admin/src/types.ts` 同名类型）。

    外层字段故意用 snake_case（与前端类型一致），只有 `request` 是 camelCase DTO。
    """

    request: PasswordRequest
    temporary_password: str
    must_change_password: bool
    expires_at: str
    audit_id: int


class PasswordRejectResult(BaseModel):
    request: PasswordRequest
    audit_id: int


# --- 任务 -------------------------------------------------------------------


class AdminTask(CamelModel):
    id: int
    code: str
    question_id: int
    user_id: int
    question: str
    username: str
    stage: str
    target_index: int | None
    status: str
    error_code: str | None
    error_message: str | None
    retry_index: int
    created_at: str
    started_at: str | None
    finished_at: str | None
    duration: str


class TaskTimelineItem(CamelModel):
    key: str
    title: str
    status: str
    time: str
    meta: str | None


class AdminTaskDetail(AdminTask):
    timeline: list[TaskTimelineItem]


class TaskMutationResult(BaseModel):
    task: AdminTask
    audit_id: int


class AdminUserDetail(AdminUser):
    recent_tasks: list[AdminTask]
    password_requests: list[PasswordRequest]


class UserStatusRequest(BaseModel):
    status: Literal["active", "disabled"]
    reason: str | None = Field(default=None, max_length=255)

    @model_validator(mode="after")
    def _require_disable_reason(self) -> UserStatusRequest:
        if self.status == "disabled" and len((self.reason or "").strip()) < 4:
            raise ValueError("禁用用户时必须填写至少 4 个字的原因")
        return self


class UserStatusResult(BaseModel):
    user: AdminUser
    audit_id: int


class ForceLogoutResult(BaseModel):
    status: str = "ok"
    audit_id: int


# --- AI 日志 ----------------------------------------------------------------


class AiLog(CamelModel):
    id: int
    time: str
    username: str
    operation: str
    model: str | None
    prompt_version: str | None
    status: str
    latency: str
    queue_wait: str
    tokens: str
    input_tokens: int | None
    output_tokens: int | None
    key_source: str | None
    error_code: str | None
    question_id: int | None
    has_raw: bool


class AiLogRawRequest(BaseModel):
    reason: str = Field(min_length=2, max_length=255)

    @field_validator("reason")
    @classmethod
    def _strip_reason(cls, value: str) -> str:
        text = value.strip()
        if len(text) < 2:
            raise ValueError("原因至少 2 个字符")
        return text


class AiLogRawResult(BaseModel):
    raw: str
    truncated: bool
    audit_id: int


# --- 审计 -------------------------------------------------------------------


class AuditLog(CamelModel):
    id: int
    time: str
    admin: str
    action: str
    target: str
    target_type: str | None
    target_id: str | None
    reason: str | None
    result: str
    ip: str
    request_id: str
    before: dict[str, Any] | None
    after: dict[str, Any] | None
    error_message: str | None


class AdminQuestionDetail(AdminQuestion):
    content_md: str
    answer_md: str | None
    explanation_md: str | None
    source_type: str
    options: Any | None
    blanks: Any | None
    tags: list[str]
    image_path: str | None
    generated_questions: list[AdminGeneratedQuestion]
    tasks: list[AdminTask]
    recent_audit: list[AuditLog]


# --- 告警 -------------------------------------------------------------------


class AlertTarget(CamelModel):
    type: str
    label: str
    to: str


class AlertItem(CamelModel):
    id: str
    severity: str
    title: str
    detail: str
    time: str
    status: str
    acknowledged_by: str | None
    acknowledged_at: str | None
    rule: str
    current: float
    threshold: float
    target: AlertTarget | None


class AlertAckRequest(BaseModel):
    note: str | None = Field(default=None, max_length=255)


# --- 概览（内部计数沿用 snake_case，与 types.ts 一致） -----------------------


class OverviewUserStats(BaseModel):
    total: int
    active: int
    disabled: int
    new_7d: int


class OverviewContentStats(BaseModel):
    questions: int
    generated: int
    practice: int
    flagged: int
    hidden: int


class OverviewAiStats(BaseModel):
    calls_24h: int
    success_rate: float
    error_rate: float
    invalid_rate: float
    p50_latency_ms: int
    p95_latency_ms: int
    input_tokens: int
    output_tokens: int
    estimated_cost: float | None


class OverviewTaskStats(BaseModel):
    queued: int
    running: int
    failed: int
    done_24h: int
    canceled_24h: int
    oldest_queue_seconds: int


class OverviewPasswordStats(BaseModel):
    pending: int
    approved_today: int
    rejected_today: int


class OverviewStats(BaseModel):
    users: OverviewUserStats
    content: OverviewContentStats
    ai: OverviewAiStats
    tasks: OverviewTaskStats
    password_requests: OverviewPasswordStats


class TrendPoint(BaseModel):
    label: str
    value: float


class OverviewTrend(BaseModel):
    success: list[TrendPoint]
    latency: list[TrendPoint]


class AdminOverview(BaseModel):
    generated_at: str
    stats: OverviewStats
    failed_tasks: list[AdminTask]
    pending_password_requests: list[PasswordRequest]
    recent_audit: list[AuditLog]
    alerts: list[AlertItem]
    trend: OverviewTrend


# --- 系统健康（混合命名按 types.ts） ----------------------------------------


class SystemEnvironment(BaseModel):
    app_env: str
    is_demo: bool
    version: str
    llm_mode: str
    worker_enabled: bool
    database: str


class SystemStatus(BaseModel):
    level: str
    summary: str
    active_alerts: int


class SystemCheck(CamelModel):
    key: str
    name: str
    status: str
    value: str
    detail: str
    checked_at: str
    meta: str


class SystemConfigRow(BaseModel):
    label: str
    value: str
    note: str


class SystemEvent(BaseModel):
    time: str
    title: str
    detail: str
    level: str


class AdminSystem(BaseModel):
    generated_at: str
    environment: SystemEnvironment
    status: SystemStatus
    checks: list[SystemCheck]
    config: list[SystemConfigRow]
    events: list[SystemEvent]


AdminUserDetail.model_rebuild()

