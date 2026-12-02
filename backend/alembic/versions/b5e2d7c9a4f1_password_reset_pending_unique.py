"""password_reset_requests：同一学生只允许一条 pending（BE-030 / 28 §5.2）。

SQLite 支持部分索引，直接建 `WHERE status='pending'` 的唯一索引；
MySQL 不支持部分索引，用 STORED 生成列（pending 时等于 user_id，否则 NULL）
+ 唯一索引兜底——NULL 不参与唯一约束，正好等价。

降级只删索引/生成列，不动数据。
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "b5e2d7c9a4f1"
down_revision: str | None = "9a4c7d2e8b1f"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_INDEX = "uq_password_reset_requests_pending_user"


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "sqlite":
        op.create_index(
            _INDEX,
            "password_reset_requests",
            ["user_id"],
            unique=True,
            sqlite_where=sa.text("status = 'pending'"),
        )
    else:
        op.execute(
            "ALTER TABLE password_reset_requests ADD COLUMN pending_user_id INTEGER "
            "GENERATED ALWAYS AS (CASE WHEN status = 'pending' THEN user_id ELSE NULL END) STORED"
        )
        op.create_index(
            _INDEX, "password_reset_requests", ["pending_user_id"], unique=True
        )


def downgrade() -> None:
    bind = op.get_bind()
    op.drop_index(_INDEX, table_name="password_reset_requests")
    if bind.dialect.name != "sqlite":
        op.drop_column("password_reset_requests", "pending_user_id")
