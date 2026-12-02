from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.v1.deps import get_current_user
from app.db.session import get_session
from app.models import User
from app.schemas.subject import (
    SubjectCreate,
    SubjectDeleteOut,
    SubjectListOut,
    SubjectOut,
)
from app.services import subject_service

router = APIRouter(prefix="/subjects", tags=["subjects"])


@router.get("", response_model=SubjectListOut)
def list_subjects(
    user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> SubjectListOut:
    return SubjectListOut(items=subject_service.list_subjects(session, user.id))


@router.post("", response_model=SubjectOut)
def create_subject(
    data: SubjectCreate,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> SubjectOut:
    return subject_service.create(session, user.id, data.name)


@router.delete("/{name}", response_model=SubjectDeleteOut)
def delete_subject(
    name: str,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> SubjectDeleteOut:
    return SubjectDeleteOut(moved=subject_service.delete(session, user.id, name))
