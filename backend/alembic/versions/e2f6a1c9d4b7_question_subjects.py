"""subjects: 用户自建错题本目录

Revision ID: e2f6a1c9d4b7
Revises: 9a4c7d2e8b1f
Create Date: 2026-12-02
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "e2f6a1c9d4b7"
down_revision: str | None = "9a4c7d2e8b1f"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "subjects",
        sa.Column(
            "id", sa.BigInteger().with_variant(sa.Integer(), "sqlite"), primary_key=True
        ),
        sa.Column(
            "user_id",
            sa.BigInteger().with_variant(sa.Integer(), "sqlite"),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.UniqueConstraint("user_id", "name", name="uq_subjects_user_name"),
    )
    op.create_index("ix_subjects_user_id", "subjects", ["user_id"])
    op.create_index("ix_subjects_created_at", "subjects", ["created_at"])
    op.execute(
        sa.text(
            "INSERT INTO subjects (user_id, name, created_at, updated_at) "
            "SELECT user_id, subject, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP "
            "FROM questions "
            "WHERE deleted_at IS NULL "
            "AND subject NOT IN ('待分析', '待分类', '全部错题') "
            "GROUP BY user_id, subject"
        )
    )


def downgrade() -> None:
    op.drop_table("subjects")
