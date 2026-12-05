# 32 · 前端 → 后端需求交接（2026-12-03）

> owner：霹雳马桶 / agent · last_updated：2026-12-03 · status：active
> read_when：后端排期；前后端联调；判断“这个字段/端点该不该做”；前端页面等后端数据时
>
> 输入：完整工作区（含 PR #150/#151）的前端代码 + `origin/main` 的后端代码 + `contracts/openapi/openapi.json` + PR #149 的 OpenAPI 差异。
> 前端实际调用以 `frontend/src/api/*.ts` 为准；管理端实际调用以 `admin/src/api/admin.ts` 为准。
> 冲突时：学生端以 OpenAPI + `05-architecture.md` 为准；管理端以 `admin/API_CONTRACT.md` 为准。

## 0. 结论（先看这里）

1. **学生端主闭环没有 P0 后端阻塞。** 认证、错题 CRUD、分析、生成、任务、练习、待复习、草稿、统计、图片、书目、BYOK、生成偏好、密码申请都已有真实端点；本次前端完整性处理后，`/forgot-password` 与强制改密也已接通现有 BE-030。
2. **需要后端补的是“展示字段/聚合”而不是新主流程。** 4 项 P1：
   - `GET /auth/me` 返回临时密码到期时间（前端据此区分“必须改密”与“已过期需重新申请”）；
   - `GET /stats/overview` 补两个练习时长字段；
   - 详情里的生成题补三个练习状态字段；
   - `GET /practice/due` 补全量学科分布（可选但能消除总数 >20 时的计数误差）。
3. **管理端 8 个端点已有实现 PR #149（open，CI 绿，`mergeState=DIRTY`）。** 用户禁用/强制下线、任务重试/取消、AI 原始输出、审计 CSV、告警 ack/unack 都在 #149 的 `backend/app/api/v1/admin/write.py` 与 OpenAPI 里；当前 `main` 的 OpenAPI 还没有这些路径。**不要重复开发**：先合并/解冲突 #149，再按 §4 的验收项核对。
4. **P2 是已登记但本次不要求后端开工的项**：错因标签、打印导出聚合、识图答案回填/题号清洗、单题质量反馈、性能安全加固。

## 1. 本次核对方式与证据

### 1.1 前端核对（完整工作区，含 #150/#151）

- 真实后端（`VITE_USE_MOCK=false`）逐页打开：`/`、`/questions`、`/questions/new`、`/questions/:id`、`/questions/:id/edit`、`/tasks`、`/practice`、`/practice/:id`、`/stats`、`/settings`、`/questions/print`。
- 页面无未捕获异常；未出现 4xx/5xx 请求（测试用假 token 的场景除外）。
- 手工验证：
  - `/forgot-password` 提交不存在账号 → `202` + 固定文案「如果账号存在，申请已提交」；
  - 临时密码用户访问任意页 → 跳 `/settings?password=change`，只显示账号/安全区；
  - 临时密码过期 → 回登录页并提示重新申请；
  - 业务接口返回 `403 PASSWORD_CHANGE_REQUIRED` → 保留 token 并切到改密区；
  - BYOK 保存返回 `503` → AI 面板降级，不拖垮账号/偏好区。
- 命令结果（2026-12-03）：
  - 完整工作区（含 #150/#151）：`pnpm lint` 0 warning、`typecheck` 通过、`test` 20 files / 115 tests、`build` 通过（仅保留 Mermaid/Three 的 chunk 体积提示）；
  - 本 PR 分支 rebase 到含 #150 的 main 后：`test` 21 files / 128 tests，其余同上。

### 1.2 后端核对

- 以 `contracts/openapi/openapi.json` 的实际路径为已实现集合。
- 学生端前端调用的端点全部能在 OpenAPI 中找到。
- 管理端 `admin/src/api/admin.ts` 与当前 `main` 的 OpenAPI 对比缺 8 个路径；PR #149 已补齐这 8 个路径并更新 OpenAPI，该分支已 rebase 到最新 main（见 §4）。

### 1.3 本 PR 边界

- 本次 PR 包含：
  - `views/ForgotPasswordView.vue`、`utils/passwordReset.ts`、`tests/forgot-password.test.ts`：FE-040 找回密码；
  - `api/client.ts`、`stores/auth.ts`、`router/index.ts`、`main.ts`、`views/LoginView.vue`、`views/SettingsView.vue`、`components/settings/ChangePasswordCard.vue`：强制改密/过期/禁用门禁；
  - `api/errors.ts`：nginx 413 文案；
  - `utils/authGuard.ts`、`utils/redirect.ts`、`tests/auth-guard.test.ts`：门禁决策、过期判断与安全回跳的单测；
  - 本交接单与 04/06/00/11 文档。
- 不在本 PR：统计/练习改版在 #150（`feat/stats-practice-redesign`），顶栏 NavTrail 在 #151（`feat/nav-hierarchy-trail`），管理端写端点在 #149（`feat/adm-writes-buttons`）。工作区另有导航并行改动，未纳入本 PR。
- 本文只描述需求，不改后端。

### 1.4 2026-12-04 真实后端联调

- 环境：后端 `main`（`3d781c9`）+ 临时 SQLite（`seed_admin` + `seed_demo`），学生端 `VITE_USE_MOCK=false`，管理端真实登录。
- 学生端逐页：`/`、`/questions`、`/questions/1`、`/questions/new`、`/questions/1/edit`、`/tasks`、`/practice`、`/practice/1`（提交一条练习 → 201）、`/stats`、`/settings`、`/questions/print`；无 4xx/5xx。
- 管理端逐页：总览、用户、密码申请、内容、任务、AI 日志、审计、告警、系统；无 4xx/5xx（仅 favicon 404）。
- 跨端流程：管理员隐藏错题 → 学生列表 12→11、详情 404；恢复 → 12；学生提交密码申请 `202` → 管理员通过 `200` → 临时密码登录 `must_change_password=true` → 改密 `204`。
- 本轮修复：
  - 审计导出丢弃后端 `X-Truncated`/`X-Total-Count`，超过 1000 行时无任何提示；现导出后按响应头提示「已导出前 1000 条（共 N 条）」，并使用后端文件名。
  - 本地真实模式被后端 `is_demo`（development/local/llm_mock）标成「演示环境」；现按 `app_env` 显示开发/本地/预发布/生产，仅 `VITE_ADMIN_DEMO` 为演示环境。
- 仍为后端缺口（前端已按可选字段降级，不影响使用）：R1 `/auth/me` 到期时间、R2 练习时长、R3 生成题练习字段、R4 `due.subjects`；管理端内容详情的原图预览还需要一个受保护的 admin 图片端点（当前 `/uploads/{user_id}/{filename}` 只允许本人）。

## 2. 学生端端点覆盖（已实现，不需要后端重做）

| 前端模块 | 调用 | 后端状态 |
|---|---|---|
| `api/auth.ts` | `POST /auth/register`、`/auth/login`、`/auth/logout`、`/auth/change-password`、`/auth/password-reset-requests`、`GET /auth/me` | 已实现 |
| `api/questions.ts` | `GET/POST /questions`、`GET/PATCH/DELETE /questions/{id}`、`POST /questions/{id}/analyze`、`POST /questions/{id}/generate` | 已实现 |
| `api/tasks.ts` | `GET /tasks`、`POST /tasks/{id}/retry`、`POST /tasks/{id}/cancel` | 已实现 |
| `api/practice.ts` | `POST/GET /practice-records`、`GET /practice/due` | 已实现 |
| `api/uploads.ts` | `POST /uploads/images`、`POST /questions/from-image` | 已实现（另有异步 jobs 端点，前端尚未切换） |
| `api/drafts.ts` | `GET/PUT/DELETE /drafts/me` | 已实现 |
| `api/stats.ts` | `GET /stats/overview` | 已实现（缺 §3.2 字段） |
| `api/settings.ts` | `GET/PUT/DELETE /settings/ai`、`GET/PUT /settings/preferences` | 已实现 |
| `api/subjects.ts` | `GET/POST /subjects`、`DELETE /subjects/{name}` | 已实现 |

> 结论：不要再为“前端页面能打开”新增学生端主端点。需要动的是下面的字段与聚合。

## 3. P1：学生端字段/聚合

### 3.1 R1 · `/auth/me` 暴露临时密码到期时间

**为什么需要**

前端现在能从 `must_change_password` 判断“必须改密”，但 `/auth/me` 对临时密码过期是豁免的（BE-030 有意如此）。没有到期时间时，过期用户会先被送到 `/settings`，提交改密才收到 `403 TEMP_PASSWORD_EXPIRED`，多走一步。

**当前实现**

- `users.temp_password_expires_at` 已存在；
- `UserResponse` 只有 `role`、`must_change_password`，没有到期时间；
- 前端 `User.temp_password_expires_at?` 已预留并会在存在时提前跳登录页。

**建议契约**

`UserResponse`（登录响应的 `user` 与 `GET /auth/me` 共用）增加：

```json
{
  "temp_password_expires_at": "2026-12-04T08:30:00Z"
}
```

- 非临时密码账号为 `null`；
- 时间用 UTC 带 `Z`（与 `PracticeDueOut.last_practiced_at` 同口径）；
- 不新增端点，不需要迁移；
- 不在列表/管理端用户接口暴露。

**验收**

1. 管理员审批临时密码后，学生登录：`must_change_password=true`，`temp_password_expires_at` 约为 24h 后；
2. `/auth/me` 同样返回；
3. 把数据库到期时间改到过去后刷新：前端清会话、回登录页并提示“临时密码已过期”；
4. 普通学生两字段分别为 `false` / `null`；
5. OpenAPI 快照更新。

**优先级**：P1。没有它也能用（改密时 403 兜底），但有它体验才完整。

### 3.2 R2 · `/stats/overview` 增加练习时长字段

**为什么需要**

统计页底部已经有“累计练习 / 平均每题”的展示位（`frontend/src/views/StatsView.vue:59`、`:252`），字段缺失时整段隐藏。产品口径见 `05-architecture.md` §6.5c（#105 / BE-032）。

**契约**

```json
{
  "total_duration_seconds": 12345,
  "average_duration_seconds": 617
}
```

- `total_duration_seconds`：当前用户全部 `practice_records.duration_seconds` 求和，与 `total_practice_records` 同口径（父题已删除的流水也算）；
- `average_duration_seconds`：`round(total / count)`；0 条记录时为 `0`；
- 两字段始终返回整数，不返回 `null`；
- 在 `StatsOverview` 中新增，不影响现有字段。

**验收**

1. 0 条练习：`0 / 0`，页面不显示时长句；
2. 2 条记录 120s + 180s：`300 / 150`；
3. 删除父题后：`total_practice_records` 与两个时长字段仍包含该流水；
4. 前端统计页页脚显示「累计练习 5 分 · 平均每题 2 分 30 秒」；
5. 测试覆盖空、单条、多条含已删父题；OpenAPI 快照更新。

**优先级**：P1。

### 3.3 R3 · 生成题补练习状态字段

**为什么需要**

详情页每张相似题卡预留了「练习 N 次 · 答对 M 次 · 最近 …」（`frontend/src/components/question/GeneratedQuestionCard.vue:29`、`:63`），字段缺失时整行隐藏。产品口径见 `05-architecture.md` §6.5c（#105 / BE-032）。

**契约**

`GeneratedQuestionOut`（`GET /questions/{id}?include=generated` 的 `generated_questions[]`，以及未来 `GET /generated-questions/{id}`）增加：

```json
{
  "practice_count": 3,
  "correct_count": 2,
  "last_practiced_at": "2026-12-03T06:20:00Z"
}
```

- 按 `practice_records.generated_question_id` 聚合；
- `practice_count`：该生成题全部练习记录数；`correct_count`：其中 `is_correct=true` 的数量；
- `last_practiced_at`：最新一条 `created_at`，UTC 带 `Z`；未练过为 `null`；
- 不要只在详情路由里逐题查询；用一次聚合查询填充，避免 N+1；
- 生成题软删/父题软删的展示仍由现有可见性规则决定，这三个字段只描述流水。

**验收**

1. 未练过的生成题：`0 / 0 / null`；
2. 两道题分别练 3/2 与 1/0：详情三张卡显示正确数字；
3. 删除父题后统计与详情不再展示该题（沿用现有过滤），不要求删除流水；
4. 10 张生成题详情请求的 SQL 数不随卡片数量线性增加；
5. OpenAPI 快照更新。

**优先级**：P1。

### 3.4 R4 · `/practice/due` 补全量学科分布（建议）

**为什么需要**

练习页 hero 的“今日队列”按学科显示计数（`frontend/src/components/practice/PracticeLaunchHero.vue:19`），但前端只能拿到 `limit=20` 的条目。`dueTotal > 20` 时学科计数只统计前 20 条，和“X 道待复习”的总数不一致。

**方案 A（推荐，后端补聚合）**

`PracticeDueOut` 增加：

```json
{
  "subjects": [
    { "subject": "数学分析", "count": 12 },
    { "subject": "线性代数", "count": 5 }
  ]
}
```

- 在应用 `limit` **之前**按完整 due 集合聚合；
- 排序：`count` 降序，同数按 `subject` 升序；
- `subjects` 只包含当前用户、当前筛选（如传了 `subject` 就只有一个）的待复习条目；
- 不包含 0 条目的学科；
- `items` 仍按原规则截断，`total` 不变。

**方案 B（不改契约的降级，前端已落地）**

保持现状，前端在 `dueTotal > items.length` 时把计数脚注改为“学科计数按队首 20 道”（随 #150 的 `PracticeLaunchHero.vue` 落地）。信息仍不完整，只作为后端未实现前的诚实降级。

**验收**

1. 构造 25 道 due、3 个学科：`total=25`，`subjects` 计数和 = 25，`items` 仍 ≤ `limit`；
2. 传 `subject=数学分析`：`subjects` 只有该学科且计数等于 `total`；
3. 没有 due：`items=[]`、`total=0`、`subjects=[]`；
4. 测试覆盖截断前后一致性；OpenAPI 与 05 §6.5 同步。

**优先级**：P1（建议）；若后端排期满，前端已临时显示“学科计数按队首 20 道”。

## 4. P1：管理端端点（PR #149 已合入 main，前端已接线）

> **先读这一段：** 2026-12-03 的 `feat/adm-writes-buttons` / PR #149 已实现本节 8 个端点与 OpenAPI，已合入 main；`admin` 前端真实模式接线已完成（`requireBackendWrite()` 已移除），本节用于验收。
> 字段与完整示例见 `admin/API_CONTRACT.md` §3/§6/§7/§8/§9。
> 所有 `/admin/*` 都要 `require_admin`；写操作必须与审计同事务；错误仍用 `{detail:{code,message,request_id}}`。

### 4.1 用户

#### `POST /api/v1/admin/users/{user_id}/status`

- Body：`{"status":"disabled","reason":"..."}` 或 `{"status":"active"}`；
- 只允许学生账号；禁用时 `reason` 至少 4 字符；
- 禁用：写 `disabled_at` / `disabled_reason`，`token_version += 1`；
- 启用：清空禁用字段，不恢复旧 token；
- 审计 action：`user.disable` / `user.enable`，before/after 至少含 `status`、`disabled_reason`；
- 返回：`{"user": UserDTO, "audit_id": 123}`；
- 错误：404 用户不存在（含管理员目标），400 原因太短。

#### `POST /api/v1/admin/users/{user_id}/force-logout`

- `token_version += 1`；
- 审计 action：`user.force_logout`；
- 返回：`{"status":"ok","audit_id":123}`；
- 验收：旧 token 下一次请求 401；多设备全部失效；登录端不受影响。

### 4.2 任务

#### `POST /api/v1/admin/tasks/{task_id}/retry`

- 仅 `failed`；`retry_index < 3`；
- 置 `queued`、清空 `error_code` / `error_message`、`retry_index += 1`；
- 审计 action：`task.retry`；
- 返回：`{"task": TaskDTO, "audit_id": 123}`；
- worker 关闭时保持 `queued` 也是合法状态，不要伪造 `running`。

#### `POST /api/v1/admin/tasks/{task_id}/cancel`

- 仅 `queued`；
- 置 `canceled`、写 `finished_at`、清空错误；
- 审计 action：`task.cancel`；
- 返回：`{"task": TaskDTO, "audit_id": 123}`；
- `running` 不打断，返回 400。

> 学生端已有 `/tasks/{id}/retry|cancel`，但管理端需要跨用户、带审计、按管理端 TaskDTO 返回，不能直接复用学生路由的权限边界。

### 4.3 AI 原始输出

#### `POST /api/v1/admin/ai-logs/{log_id}/raw`

- Body：`{"reason":"排查超时"}`，`reason` 至少 2 字符；
- 审计 action：`ai_log.view_raw`，记录 reason；
- 返回：`{"raw":"...","truncated":false,"audit_id":123}`；
- `raw` 截断到 8000 字符；`Cache-Control: no-store`；
- 不在列表/详情返回 raw。

### 4.4 审计导出

#### `GET /api/v1/admin/audit/export.csv`

- Query 与列表一致：`q`、`result`；
- UTF-8 BOM + 中文表头；字段带引号转义；最多 1000 行；
- 审计 action：`audit.export`；
- 返回 `text/csv`，`Content-Disposition: attachment`；
- 不导出密码、JWT、完整 API Key、原始 AI 输出。

### 4.5 告警确认

#### `POST /api/v1/admin/alerts/{key}/ack`

- Body 可选：`{"note":"..."}`；
- 按 `alert_key` upsert `admin_alert_acks`；
- 审计 action：`alert.ack`；
- 返回当前 `AlertItem` DTO（状态变 `acknowledged`，带确认人/时间）。

#### `POST /api/v1/admin/alerts/{key}/unack`

- 删除 ack；
- 审计 action：`alert.unack`；
- 返回 204。

**验收（§4 整体）**

1. 用管理员 token 调用全绿；学生 token 全部 403；
2. 每个写操作成功/失败都留审计；审计失败回滚业务；
3. 用户禁用后旧 token 立刻 401；强制下线后同样；
4. 任务重试/取消后 `GET /admin/tasks/{id}` 的 timeline 与实际状态一致；
5. 原始输出请求带 reason 才成功，且响应头 `no-store`；
6. CSV 用 Excel 打开中文不乱码、引号不破坏列；
7. 告警 ack 后 `GET /admin/alerts` 返回 `acknowledged`，unack 后回到 `active`；
8. OpenAPI 快照与 `admin/API_CONTRACT.md` 同步。

## 5. P2：已登记、本次不要求开工

| 项 | 来源 | 说明 | 前端现状 |
|---|---|---|---|
| 错因微标签 `practice_records.error_reason` | #127 / `31-frontend-issue-plan.md` §13 | 新字段 + 迁移 + 统计聚合 | 前端不造假数据，等字段 |
| 打印卷导出聚合端点 | #109 Phase 2 | 一次返回原题 + 生成题，避免 N+1 | 前端当前 20 题、详情并发 3 |
| 识图回填学生手写答案 | `27-ui-review-20261121.md` 3962 | 识图后处理/OCR 能力 | 当前只提取题干文本 |
| 识图去原图题号 | `27-ui-review-20261121.md` 3974 | prompt/清洗规则 | 当前原样返回 |
| 单题质量反馈 | BE-015 | 生成题质量标记，不覆盖原记录 | 目前只有「重排该段」 |
| 性能/安全加固 | BE-016 | 索引、限流、XSS/CORS/文件校验 | 前端已有超时/错误态 |
| 异步识图 jobs 前端切换 | 后端已有 `/questions/from-image/jobs` | 轮询排队号，避免同步 180s | 当前仍用同步 `from-image` |
| 管理端图片预览 | ADM-006 Phase 2 | 管理员看原图 | 当前不拼 URL |
| `GET /generated-questions/{id}` | 05 §6.4 文档有、OpenAPI 无 | 单题详情；当前前端不调用 | 不阻塞 |

## 6. 建议实现顺序

1. **R1 + R2 + R3**：都是 schema/聚合改动，互不依赖；先做可以把统计/详情页最后两处占位补齐。
2. **R4**：如果做，和 `GET /practice/due` 的现有测试一起改。
3. **管理端（已由 #149 实现）**：先 rebase/解决 #149 的冲突并合并；合并后按 §4 的验收项跑一遍，不再新开实现分支。
4. **管理端验收**：raw、CSV、告警 ack 的 reason/审计/no-store/BOM 边界按 §4 核对。

## 7. 联调与验收命令

后端：

```bash
cd backend
uv run ruff check app tests
uv run pytest
# OpenAPI 快照重导后确认 diff 只包含本次字段/路径
```

前端（学生端 + 管理端）：

```bash
cd frontend && pnpm lint && pnpm typecheck && pnpm test && pnpm build
cd ../admin && pnpm typecheck && pnpm build
```

手工检查：

- `/stats` 页脚出现时长；
- `/questions/{id}` 生成题卡出现练习次数；
- `/practice` 学科计数与总数一致（25 条 due 的场景）；
- 管理端用户禁用/强制下线、任务重试/取消、AI raw、审计导出、告警 ack/unack 全部走真实接口；
- `/forgot-password` 在真后端返回 202，临时密码登录后强制改密。

## 8. 本次前端已经做掉、后端不需要配合的部分

- `/forgot-password` 页面、登录入口、固定 202 文案、429/网络错误；
- `PASSWORD_CHANGE_REQUIRED` / `TEMP_PASSWORD_EXPIRED` / `ACCOUNT_DISABLED` 的全局守卫与拦截器；
- 强制改密模式只显示账号与安全区，避免触发被门禁拒绝的 `/settings/*`；
- 413 由 nginx 直接返回时的「图片太大，请压缩或裁剪后重试」；
- BYOK `PUT /settings/ai` 返回 503 时降级到“个人 Key 暂未开放”，不拖垮设置页；
- 现有统计/练习改版的导航层级与页面状态。

## 9. 变更记录

| 日期 | 变更 | 变更人 |
|---|---|---|
| 2026-12-03 | 新建：综合当前前后端代码，列出学生端 P1 字段/聚合与管理端 8 个端点；记录本次前端完整性处理。补充：管理端 8 端点已由 PR #149 实现，本文改为验收口径 | 霹雳马桶 / agent |
| 2026-12-03 | 作为独立 PR `feat/frontend-completeness-handoff` 提交；明确与 #149/#150/#151 的边界 | 霹雳马桶 / agent |
| 2026-12-03 | 按 zhouyuliang0606 review 整改：过期判断改为守卫函数（保留 R1 TODO）、补 `handleAuthGate`/guard/redirect 单测、重命名 401/403 豁免常量、强制改密后保留回跳 | 霹雳马桶 / agent |
