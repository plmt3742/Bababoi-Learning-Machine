"""questions 内容治理字段：隐藏与质量标记（ADM-006）

Revision ID: a7c4e9b2d156
Revises: f4b8d2c61a90
Create Date: 2026-12-03

管理端内容页需要区分「隐藏」与「标记 bad output」：
- 隐藏复用已有的 questions.status（confirmed/hidden），另存时间与原因；
- 标记是质量队列字段，不影响学生端可见性，单独存 flagged_at/flag_reason。
两列都允许为空，旧数据不需要回填。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a7c4e9b2d156"
down_revision: str | None = "f4b8d2c61a90"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("questions") as batch_op:
        batch_op.add_column(sa.Column("hidden_at", sa.DateTime(), nullable=True))
        batch_op.add_column(
            sa.Column("hidden_reason", sa.String(length=255), nullable=True)
        )
        batch_op.add_column(sa.Column("flagged_at", sa.DateTime(), nullable=True))
        batch_op.add_column(
            sa.Column("flag_reason", sa.String(length=255), nullable=True)
        )


def downgrade() -> None:
    with op.batch_alter_table("questions") as batch_op:
        batch_op.drop_column("flag_reason")
        batch_op.drop_column("flagged_at")
        batch_op.drop_column("hidden_reason")
        batch_op.drop_column("hidden_at")
