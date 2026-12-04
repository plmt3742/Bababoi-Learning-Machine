"""issue 156: username casefold key + practice grading source

Revision ID: b2d4e6f8a0c1
Revises: ff9f24a0f520
Create Date: 2026-12-04 18:00:00.000000

- users.username_key：登录/查重统一 casefold，显示保留原大小写（#156 P1-8）。
  回填后建唯一索引；若库里已有 ADMIN/admin 这类同形账号，迁移会在这里失败，
  需要先人工合并——静默改掉其中一行的用户名更危险。
- practice_records.grading_source：选择题服务端判分为 server，其余保留学生自评
  并标 client，统计可区分口径（#156 P2-16）。
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "b2d4e6f8a0c1"
down_revision: str | None = "ff9f24a0f520"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("users", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column(
                "username_key",
                sa.String(length=32),
                nullable=False,
                server_default="",
            )
        )

    op.execute("UPDATE users SET username_key = lower(username)")

    with op.batch_alter_table("users", schema=None) as batch_op:
        batch_op.alter_column("username_key", server_default=None)
        batch_op.create_index("ux_users_username_key", ["username_key"], unique=True)

    with op.batch_alter_table("practice_records", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column(
                "grading_source",
                sa.String(length=16),
                nullable=False,
                server_default="client",
            )
        )


def downgrade() -> None:
    with op.batch_alter_table("practice_records", schema=None) as batch_op:
        batch_op.drop_column("grading_source")

    with op.batch_alter_table("users", schema=None) as batch_op:
        batch_op.drop_index("ux_users_username_key")
        batch_op.drop_column("username_key")
