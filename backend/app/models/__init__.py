"""全部 ORM 模型集中导出，Alembic autogenerate 靠这个包看到所有表。"""
from app.db.base import Base
from app.models.admin import AdminAlertAck, AdminAuditLog, PasswordResetRequest
from app.models.ai_settings import UserAiSettings
from app.models.cache import VisionExtractCache
from app.models.draft import Draft
from app.models.generation import GeneratedQuestion, GenerationTask
from app.models.question import Question, QuestionTag, Tag
from app.models.records import AiCallLog, PracticeRecord
from app.models.subject import Subject
from app.models.user import User
from app.models.vision import VisionJob

__all__ = [
    "Base",
    "User",
    "Question",
    "Tag",
    "QuestionTag",
    "GeneratedQuestion",
    "GenerationTask",
    "Draft",
    "UserAiSettings",
    "VisionExtractCache",
    "VisionJob",
    "PracticeRecord",
    "Subject",
    "AiCallLog",
    "AdminAuditLog",
    "PasswordResetRequest",
    "AdminAlertAck",
]
