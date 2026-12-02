from __future__ import annotations

from pydantic import BaseModel, Field, field_validator


def _clean_name(value: str) -> str:
    name = value.strip()
    if not name:
        raise ValueError("学科名不能为空")
    return name


class SubjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=32)

    @field_validator("name")
    @classmethod
    def name_is_clean(cls, value: str) -> str:
        return _clean_name(value)


class SubjectOut(BaseModel):
    name: str
    question_count: int
    system: bool


class SubjectListOut(BaseModel):
    items: list[SubjectOut]


class SubjectDeleteOut(BaseModel):
    moved: int
