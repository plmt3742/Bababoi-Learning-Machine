# admin · 内部运维台

> 状态：Admin 前端已完成真实 API 接线（#120）；后端地基 #123、只读 #124、密码审批 #145、写端点 #149 已合。**真实模式写操作已接线，不再被 `requireBackendWrite()` 拦截**；三处「待接入」文案与密码页过期提示已同步。
> 决策：`docs/adr/ADR-005-admin-console.md` + ADR-009。
> 新会话交接：`docs/agent/30-admin-frontend-handoff.md`。
> 重要：默认没有管理员账号；真实登录依赖后端 seed；本地演示模式可用 `admin / admin123`，仅用于看页面。

## 当前状态

- 前端是独立 Vue 3 + Vite + TS + Arco 应用，保留 Calm Academic 视觉。
- 所有页面已从 mock 数据切到真实 API 层；`src/mock/data.ts` 已删除。
- 管理员登录、总览、用户、密码申请、内容、任务、AI 日志、审计、告警、系统健康均已接线。
- 后端 ADM-002 地基已合（#123）：`users.role`、`require_admin`、管理员登录与审计基础；只读端点 #124、密码审批 #145、内容治理（`/admin/questions` + moderation）已合，8 个写端点（用户禁用/强制下线、任务重试/取消、AI raw、审计 CSV、告警 ack/unack）已由 PR #149 合入 main。前端已完成真实模式接线，按钮直接调用这些接口；逐项验收见 `../docs/agent/32-frontend-backend-requirements-20261203.md` §4。
- 本地演示模式会拦截 `/api/v1/admin/*`，可直接看完整页面；数据只在内存里，刷新会重置。
- 前端 `pnpm typecheck` 与 `pnpm build` 通过；真实 E2E 待后端写端点完成后进行。

## 启动

```bash
cd admin
pnpm install
pnpm dev
```

开发地址：`http://127.0.0.1:5174/admin/login`。
Vite 已代理 `/api` 到 `http://127.0.0.1:8000`。

```bash
pnpm typecheck
pnpm build
```

## 管理员账号

后端已实现 `users.role`、`require_admin`、`POST /api/v1/admin/auth/login`、`GET /api/v1/admin/me`（#123）；管理员账号用 `backend/scripts/seed_admin.py` 创建，命令见 `docs/agent/29-admin-backend-handoff.md`。

前端不保存、不显示默认密码。

### 本地演示模式

```bash
cp .env.example .env.local
# 编辑 .env.local：VITE_ADMIN_DEMO=true
pnpm dev
```

账号：`admin` / `admin123`。该模式只用于本地看页面，数据不持久化。demo 模块只在 `pnpm dev` 下动态加载；`pnpm build` 会连同演示数据与口令一起从产物中剔除，生产包不含 demo 分支。

## 后端合同

完整实现合同：[`API_CONTRACT.md`](./API_CONTRACT.md)

后端同学交接单：[`../docs/agent/29-admin-backend-handoff.md`](../docs/agent/29-admin-backend-handoff.md)

产品/范围定稿：`origin/docs/admin-console-plan` 分支的 `docs/agent/28-admin-console.md` 与 `docs/adr/ADR-009-admin-in-demo.md`。

核心端点：

```text
POST /api/v1/admin/auth/login
GET  /api/v1/admin/me
POST /api/v1/admin/logout
GET  /api/v1/admin/overview
GET  /api/v1/admin/users
GET  /api/v1/admin/users/{id}
POST /api/v1/admin/users/{id}/status
POST /api/v1/admin/users/{id}/force-logout
GET  /api/v1/admin/password-requests
POST /api/v1/admin/password-requests/{id}/approve
POST /api/v1/admin/password-requests/{id}/reject
POST /api/v1/admin/password-requests/{id}/regenerate-temp-password
POST /api/v1/auth/password-reset-requests
GET  /api/v1/admin/questions
GET  /api/v1/admin/questions/{id}
POST /api/v1/admin/questions/{id}/moderation
GET  /api/v1/admin/tasks
GET  /api/v1/admin/tasks/{id}
POST /api/v1/admin/tasks/{id}/retry
POST /api/v1/admin/tasks/{id}/cancel
GET  /api/v1/admin/ai-logs
GET  /api/v1/admin/ai-logs/{id}
POST /api/v1/admin/ai-logs/{id}/raw
GET  /api/v1/admin/audit
GET  /api/v1/admin/audit/{id}
GET  /api/v1/admin/audit/export.csv
GET  /api/v1/admin/alerts
POST /api/v1/admin/alerts/{key}/ack
POST /api/v1/admin/alerts/{key}/unack
GET  /api/v1/admin/system
```

## 结构

```text
admin/
├── src/api/          # client.ts + 全部 admin API 函数
├── src/stores/       # auth.ts + adminData.ts
├── src/layouts/      # AdminShell
├── src/components/   # KPI / 状态标签 / 审批弹窗 / 趋势图
├── src/views/        # 10 个页面
├── src/styles/       # admin.css + Calm Academic 对齐样式
└── API_CONTRACT.md   # 后端实现合同
```

## 安全边界

- 管理端会话与学生端一样走 HttpOnly `bababoi_session` Cookie（8h TTL）+ CSRF 双提交（#156 P2-15），localStorage 不保存 token。
- 不返回 `password_hash`、API Key 密文、完整 Key 或临时密码。
- 原始 AI 输出需要单独请求并写审计。
- 所有管理员写操作由后端写审计；前端不做本地伪造。

## 已知未完成

- 后端只读/写端点（overview/users/tasks/ai-logs/audit/system 等）均已合入 main（#124/#145/#149）；真实端到端联调仍需在部署环境走一遍。
- 密码申请审批、内容审核、用户禁用/强制下线、任务重试/取消、AI raw、审计 CSV、告警确认均已接线并可用（32 号单 §4）。
- 部分后端合同没有的聚合指标在页面上显示 `—`，不编造数字。
