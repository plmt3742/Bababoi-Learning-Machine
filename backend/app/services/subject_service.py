from __future__ import annotations

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.errors import ApiError, ErrorCode
from app.models import Question, Subject
from app.schemas.subject import SubjectOut

PENDING_SUBJECT = "待分析"
UNCATEGORIZED_SUBJECT = "待分类"
SYSTEM_SUBJECTS = frozenset({PENDING_SUBJECT, UNCATEGORIZED_SUBJECT})
RESERVED_NAMES = SYSTEM_SUBJECTS | {"全部错题"}


def _clean(name: str) -> str:
    cleaned = name.strip()
    if not cleaned:
        raise ApiError(ErrorCode.VALIDATION_ERROR, "学科名不能为空", 400)
    if len(cleaned) > 32:
        raise ApiError(ErrorCode.VALIDATION_ERROR, "学科名最多 32 个字符", 400)
    return cleaned


def ensure(session: Session, user_id: int, name: str) -> Subject | None:
    cleaned = name.strip()
    if not cleaned or cleaned in RESERVED_NAMES:
        return None
    existing = session.scalar(
        select(Subject).where(Subject.user_id == user_id, Subject.name == cleaned)
    )
    if existing is not None:
        return existing
    subject = Subject(user_id=user_id, name=cleaned)
    session.add(subject)
    session.flush()
    return subject


def list_subjects(session: Session, user_id: int) -> list[SubjectOut]:
    counts = dict(
        session.execute(
            select(Question.subject, func.count())
            .where(
                Question.user_id == user_id,
                Question.deleted_at.is_(None),
                Question.status != "hidden",
            )
            .group_by(Question.subject)
        ).all()
    )
    stored = session.scalars(select(Subject.name).where(Subject.user_id == user_id)).all()
    names = [
        name
        for name in dict.fromkeys([*stored, *counts.keys(), UNCATEGORIZED_SUBJECT])
        if name and name != "全部错题"
    ]
    return [
        SubjectOut(
            name=name,
            question_count=int(counts.get(name, 0)),
            system=name in SYSTEM_SUBJECTS,
        )
        for name in names
    ]


def create(session: Session, user_id: int, name: str) -> SubjectOut:
    cleaned = _clean(name)
    if cleaned in RESERVED_NAMES:
        raise ApiError(ErrorCode.VALIDATION_ERROR, "系统书目不能手动新建", 400)
    existing = session.scalar(
        select(Subject).where(Subject.user_id == user_id, Subject.name == cleaned)
    )
    if existing is not None:
        raise ApiError(ErrorCode.VALIDATION_ERROR, "这个错题本已经存在", 409)
    subject = Subject(user_id=user_id, name=cleaned)
    session.add(subject)
    session.commit()
    count = session.scalar(
        select(func.count())
        .select_from(Question)
        .where(
            Question.user_id == user_id,
            Question.subject == cleaned,
            Question.deleted_at.is_(None),
            Question.status != "hidden",
        )
    )
    return SubjectOut(name=subject.name, question_count=int(count or 0), system=False)


def delete(session: Session, user_id: int, name: str) -> int:
    cleaned = _clean(name)
    if cleaned in SYSTEM_SUBJECTS:
        raise ApiError(ErrorCode.VALIDATION_ERROR, "系统书目不能删除", 400)
    stored = session.scalar(
        select(Subject).where(Subject.user_id == user_id, Subject.name == cleaned)
    )
    moved = session.scalar(
        select(func.count())
        .select_from(Question)
        .where(
            Question.user_id == user_id,
            Question.subject == cleaned,
            Question.deleted_at.is_(None),
        )
    ) or 0
    if stored is None and moved == 0:
        raise ApiError(ErrorCode.NOT_FOUND, "错题本不存在", 404)
    if moved:
        session.execute(
            update(Question)
            .where(Question.user_id == user_id, Question.subject == cleaned)
            .values(subject=UNCATEGORIZED_SUBJECT)
        )
    if stored is not None:
        session.delete(stored)
    session.commit()
    return int(moved)
