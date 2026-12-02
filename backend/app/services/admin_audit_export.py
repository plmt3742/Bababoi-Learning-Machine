"""审计 CSV 导出（ADM-008）。

筛选条件与 `read.list_audit` 同口径；UTF-8 BOM + 中文表头，最多 1000 行。
导出动作本身写 `audit.export` 审计，由路由同一事务提交。
"""
from __future__ import annotations

import csv
import io

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models import AdminAuditLog
from app.services.admin_actions import actions_matching, label
from app.utils.admin_time import to_display
from app.utils.search import contains_pattern

EXPORT_MAX_ROWS = 1000


def _like(column, keyword: str):
    return column.ilike(contains_pattern(keyword), escape="\\")


def build_conditions(
    q: str | None, result: str
) -> list:
    conditions = []
    if result != "all":
        conditions.append(AdminAuditLog.result == result)
    keyword = (q or "").strip()
    if keyword:
        matches = [
            _like(AdminAuditLog.actor_username, keyword),
            _like(AdminAuditLog.action, keyword),
            _like(AdminAuditLog.target_label, keyword),
            _like(AdminAuditLog.target_id, keyword),
            _like(AdminAuditLog.reason, keyword),
            _like(AdminAuditLog.request_id, keyword),
            _like(AdminAuditLog.ip, keyword),
        ]
        codes = actions_matching(keyword)
        if codes:
            matches.append(AdminAuditLog.action.in_(codes))
        conditions.append(or_(*matches))
    return conditions


def build_csv(session: Session, q: str | None, result: str) -> tuple[str, int]:
    conditions = build_conditions(q, result)
    rows = session.scalars(
        select(AdminAuditLog)
        .where(*conditions)
        .order_by(AdminAuditLog.created_at.desc())
        .limit(EXPORT_MAX_ROWS)
    ).all()
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        ["时间", "管理员", "动作", "目标类型", "目标", "原因", "结果", "IP", "请求ID"]
    )
    for row in rows:
        writer.writerow(
            [
                to_display(row.created_at, seconds=False) or "",
                row.actor_username or "系统",
                label(row.action),
                row.target_type or "",
                row.target_label or row.target_id or "",
                row.reason or "",
                row.result,
                row.ip,
                row.request_id,
            ]
        )
    return "\ufeff" + buffer.getvalue(), len(rows)
