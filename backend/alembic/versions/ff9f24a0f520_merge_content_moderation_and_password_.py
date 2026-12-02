"""合并内容治理与密码重置两个迁移头

Revision ID: ff9f24a0f520
Revises: a7c4e9b2d156, b5e2d7c9a4f1
Create Date: 2026-12-03 01:45:06.789542

本分支的内容治理迁移（`a7c4e9b2d156`）基于章节下线，而 main 的密码重置迁移
（`b5e2d7c9a4f1`）基于管理端地基，两条链互不依赖。合并后保留单头，升级时
两个迁移都会执行；这里不需要额外 DDL。
"""
from __future__ import annotations

from collections.abc import Sequence

revision: str = "ff9f24a0f520"
down_revision: tuple[str, str] = ("a7c4e9b2d156", "b5e2d7c9a4f1")
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
