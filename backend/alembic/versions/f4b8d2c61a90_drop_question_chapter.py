"""drop questions.chapter（章节功能下线，ADR-013）

Revision ID: f4b8d2c61a90
Revises: e2f6a1c9d4b7
Create Date: 2026-12-02

章节不再作为产品字段：录入/编辑/列表/详情/打印与识图链路都不再读写它。
旧数据没有可靠来源（用户无法填写、模型初判也只照抄页眉），保留只会继续
制造"详情页标题与题面不一致"的问题，因此直接删除该列。
"""
from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision: str = "f4b8d2c61a90"
down_revision: str | None = "e2f6a1c9d4b7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("questions") as batch_op:
        batch_op.drop_column("chapter")


def downgrade() -> None:
    # 回滚只能恢复列，无法恢复被删除的章节文本。
    with op.batch_alter_table("questions") as batch_op:
        batch_op.add_column(sa.Column("chapter", sa.String(length=64), nullable=True))
