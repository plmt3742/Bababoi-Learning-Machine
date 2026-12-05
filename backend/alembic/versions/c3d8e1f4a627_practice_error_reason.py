"""#127 practice_records.error_reason 错因微标签

Revision ID: c3d8e1f4a627
Revises: b2d4e6f8a0c1
Create Date: 2026-12-05
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision: str = "c3d8e1f4a627"
down_revision: str | None = "b2d4e6f8a0c1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "practice_records",
        sa.Column("error_reason", sa.String(length=32), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("practice_records", "error_reason")
