"""生成题详情路由（BE-015）：单题详情与重生成（05 §6.5）。"""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.v1.deps import get_current_user
from app.db.session import get_session
from app.models import User
from app.schemas.question import GeneratedQuestionOut, GeneratedTaskRef, GenerateTasksOut
from app.services import generated_question_service, practice_service

router = APIRouter(prefix="/generated-questions", tags=["generated-questions"])


@router.get("/{generated_id}", response_model=GeneratedQuestionOut)
def get_generated_question(
    generated_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> GeneratedQuestionOut:
    row = generated_question_service.get_owned_generated(session, user.id, generated_id)
    return practice_service.generated_out(session, user.id, [row])[0]


@router.post("/{generated_id}/regenerate", response_model=GenerateTasksOut)
def regenerate_generated_question(
    generated_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> GenerateTasksOut:
    """重生成一道生成题：只排它所在的段，成功后按格替换，不影响其它两段。"""
    task = generated_question_service.regenerate(session, user.id, generated_id)
    return GenerateTasksOut(
        tasks=[
            GeneratedTaskRef(
                task_id=task.id,
                target_index=task.target_index,
                difficulty=task.difficulty,
            )
        ]
    )
