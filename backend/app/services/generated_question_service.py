"""生成题单题重生成（BE-015 / 05 §6.5）。

复用现有单段入队：只排「原题 + target_index」那一段，成功后 worker 按格替换
（软删同格旧行、写新行），不改其它两段，也不覆盖原记录。
"""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ApiError, ErrorCode
from app.models import GeneratedQuestion, GenerationTask, Question
from app.services import task_service


def get_owned_generated(
    session: Session, user_id: int, generated_id: int
) -> GeneratedQuestion:
    """只按当前用户、子行未删、父题未删匹配；否则一律 404，不泄露存在性。

    05 §5.2：删父题不级联生成题（有意为之），所以每个读生成题的入口都要自己
    补父题 `deleted_at IS NULL`，否则学生删掉错题后仍能凭旧 id 读回内容。
    """
    row = session.execute(
        select(GeneratedQuestion)
        .join(Question, GeneratedQuestion.parent_question_id == Question.id)
        .where(
            GeneratedQuestion.id == generated_id,
            GeneratedQuestion.user_id == user_id,
            GeneratedQuestion.deleted_at.is_(None),
            # 父题归属必须再绑一次：生成题与父题正常同主，但读接口不能
            # 只信子行的 user_id，脏数据/迁移行也不能带出别人的题干。
            Question.user_id == user_id,
            Question.deleted_at.is_(None),
            # 管理端隐藏题和学生端同一口径：不能凭旧 generated id 读回内容
            # 或继续入队重生成。
            Question.status != "hidden",
        )
    ).scalar_one_or_none()
    if row is None:
        raise ApiError(ErrorCode.NOT_FOUND, "生成题不存在", 404)
    return row


def regenerate(
    session: Session, user_id: int, generated_id: int
) -> GenerationTask:
    row = get_owned_generated(session, user_id, generated_id)
    if row.target_index is None:
        raise ApiError(
            ErrorCode.VALIDATION_ERROR,
            "历史生成题没有段位，请对原题重新生成整组",
            400,
        )
    # 历史/脏数据的难度可能不是 easy|medium|hard；非法值按该段默认档跑，
    # 避免把坏值带进任务 DTO 或 prompt。
    difficulty = (
        row.difficulty
        if row.difficulty in task_service.SEGMENT_DIFFICULTIES
        else None
    )
    tasks = task_service.enqueue_generation(
        session,
        user_id,
        row.parent_question_id,
        target_index=row.target_index,
        difficulty=difficulty,
    )
    return tasks[0]
