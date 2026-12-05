---
owner: 霹雳马桶
last_updated: 2026-12-03
status: active
read_when: 新建文件/目录前；review 目录结构时；agent 不确定文件该放哪时
---

# 06 · 文件树与目录职责

## 1. 当前状态

> 2026-11-07 更新：`frontend/` 已完成 FE-001~026；FE-027 新增题目编辑（复用 `views/QuestionCreateView.vue` 的 `/questions/:id/edit`）、设置页生成偏好、图片 `incomplete` 拦截、`vitest.config.ts` 与 `tests/*.test.ts`。`components/` 新增 `home/`、`practice/`、`stats/`、`ai/GenerationSegments`、`question/editor/`、`question/image/`、`upload/`；`components/layout/` 为 `AppShell/AppTopBar/BrandMark/navigation`。新增 `admin/` 占位（ADR-005/009，进入 11.29 演示，结构与演示档位见 `admin/README.md` 与 `28-admin-console.md`）；BYOK 见 ADR-007（P1）；题型一致性开关见 ADR-008。下面的早期骨架树仅保留历史参考，实际文件以 `git ls-files` 为准。
>
> 以 `git ls-files` 为准；`Resource/`、`tools/`、`docs/learning/` 为本地目录，已 gitignore。

```text
BababoiLearningMachine/
├── AGENTS.md
├── README.md                      # 项目说明/结构/快速开始
├── .gitignore                     # Resource/、tools/、.env、依赖、数据等不上传
├── .github/
│   ├── workflows/ci.yml           # CI：backend + frontend（PR #10）
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug.md
│   │   └── feature.md
│   └── pull_request_template.md
├── Resource/                      # 本地只读参考，不上传仓库
├── frontend/
│   ├── README.md                  # 学生端说明（Calm Academic）
│   ├── public/
│   ├── src/                       # api/assets/components/...
│   ├── tests/
│   └── e2e/
├── admin/                         # 内部运维台（占位，ADR-005/009；进入 11.29 演示）
│   └── README.md                  # 规划与范围；业务代码待 ADM-002+
├── backend/                       # 按 2026-11-07 实际结构（BE-001~021 落地后）
│   ├── README.md                  # 状态与待办
│   ├── pyproject.toml             # uv + ruff + pytest；BE-014 起含 pillow / python-multipart
│   ├── uv.lock
│   ├── .env.example               # 键名以 app/core/config.py 为准
│   ├── start-dev.bat              # 一键起本地：默认 mock，带 `real` 参数读 .env 的 Key
│   ├── alembic.ini
│   ├── alembic/versions/
│   │   ├── 7d155a41e345_initial_schema.py
│   │   ├── 3f9c1a7e5b24_generated_slot_and_task_difficulty.py   # ADR-006 两列 + 历史格位回填
│   │   ├── c8e1b6a4d902_generation_preferences_and_policy.py   # BE-026：偏好开关 + type_policy + 偏好时间
│   │   ├── b7c2f4a91d30_vision_extract_cache.py                 # BE-024：识图结果缓存
│   │   ├── c4e8a1d62f37_vision_cache_model_and_force.py         # BE-024：缓存键加 model + 强刷列
│   │   ├── e9b1c7f3a2d5_user_ai_settings.py                     # BE-020：BYOK 设置表
│   │   ├── b3c7d9e1f204_users_token_version.py                  # BE-028：会话版本号（历史行回填 0）
│   │   ├── 9a4c7d2e8b1f_admin_console_foundation.py              # ADM-002/009：role/禁用/审计/密码申请/告警确认
│   │   └── e2f6a1c9d4b7_question_subjects.py                     # 错题本书目目录（题目学科回填成目录行）
│   ├── static/test-console.html   # 本地测试台：登录/录错题/分析/三段生成/练习/识图上传
│   ├── scripts/
│   │   ├── spike_llm.py                    # 真模型连通性与输出质量（不进 CI）
│   │   ├── export_openapi.py               # 导出 contracts/openapi/openapi.json（--check 给 CI）
│   │   ├── measure_type_consistency.py     # strict 题型一致率复测（要真 Key）
│   │   ├── measure_segment_similarity.py   # ADR-006 判据复现（要真 Key，不打印密钥）
│   │   └── seed_admin.py                   # ADM-002：创建/提升管理员（无默认口令，生产拒跑）
│   ├── app/
│   │   ├── main.py                # 装配路由 + 启动恢复（reset_stale_running）+ 拉起 worker
│   │   ├── core/                  # config / security / session（Cookie+CSRF） / errors / observability / rate_limit / http_hardening
│   │   ├── db/                    # base / session
│   │   ├── models/                # user / question / subject / generation / records / draft / cache / vision / admin
│   │   ├── schemas/               # auth / question / subject / image / practice / drafts / stats / settings / vision / admin / text
│   │   ├── api/v1/                # health / auth / deps / questions / subjects / tasks / practice / images / drafts / stats / settings / admin/
│   │   │                          # / generated_questions（单题详情/重生成）
│   │   │                          # admin/：auth（登录公开）/ read（内容/任务/日志只读）/ write（审批/内容治理/用户与任务写/导出/告警）
│   │   ├── services/              # auth_service / question_service / task_service / task_worker
│   │   │                          # / vision_job_service / vision_worker / generated_question_service
│   │   │                          # / practice_service + image_service / extraction_service / ai_log
│   │   │                          # / draft_service / stats_service / audit_service / admin_auth_service
│   │   │                          # / subject_service（书目目录：新增/计数/删书归待分类）
│   │   │                          # / admin_serializers / admin_stats_service / admin_actions
│   │   │                          # / admin_write_service（用户/任务/AI raw/告警/导出）
│   │   │                          # / password_reset_service（BE-030 申请/审批/临时密码）
│   │   ├── ai/                    # client / prompts / parser / pipeline / validator / errors
│   │   └── utils/                 # client_ip（反代后取真实来源 IP）/ admin_time（UTC+8 展示格式）/ search（LIKE 转义）
│   ├── fixtures/                  # 目前为空；识图实拍样本在 _scratch/images/（不入库）
│   └── tests/                     # ai / auth / admin_auth / admin_read / password_gate / client_ip / drafts_api / health /
│                                  # images_api / migrations / models / openapi_snapshot / password_reset /
│                                  # practice_api / question_schema / questions_api / sessions /
│                                  # settings_* / stats_api / tasks / vision_cache + conftest
├── contracts/
│   ├── README.md
│   ├── openapi/README.md + openapi.json   # FastAPI 导出快照（BE-009；CI 比对防漂移）
│   └── examples/README.md
├── deploy/
│   └── README.md                  # compose/nginx 待 OPS-001
├── scripts/
│   └── README.md                  # 跨端开发脚本待补
├── tools/                         # 本地工具，不上传（gitignore）
│   ├── README.md
│   └── opencode-session-monitor/  # 本地会话/子 agent 监控
└── docs/
    ├── README.md
    ├── adr/
    │   ├── README.md
    │   ├── ADR-000-template.md
    │   ├── ADR-001-tech-stack.md
    │   ├── ADR-002-mvp-scope.md
    │   ├── ADR-003-image-input-vision.md
    │   └── ADR-004-image-text-extraction.md
    ├── agent/
    │   ├── README.md
    │   ├── 00-context.md
    │   ├── 01-project.md
    │   ├── 02-goals.md
    │   ├── 03-roadmap.md
    │   ├── 04-todos.md
    │   ├── 05-architecture.md
    │   ├── 06-file-tree.md
    │   ├── 07-workflow.md
    │   ├── 08-design-playbook.md
    │   ├── 09-risks.md
    │   ├── 10-resources.md
    │   ├── 11-agent-handoff.md
    │   ├── 12-backend-alignment.md
    │   └── 13-backend-merge-audit.md
    ├── interaction/                # 框题交互参考 demo（main；图片 v2 后仅历史参考）
    ├── learning/                   # 本地学习笔记（gitignore，不上传）
    └── product/
        ├── README.md
                ├── 开源项目调研.md
        ├── 01-prd-lite.md
        ├── 02-ia-and-flows.md
        ├── 03-page-specs.md
        ├── 04-design-system.md
        ├── 05-ue-spec.md
        ├── 06-draft-dual-write.md
        ├── 07-page-drafts.md       # 本分支有，main 尚未合并
        ├── 08-interaction-map.md   # 本分支有，main 尚未合并
        └── drafts/
            ├── prototype.html      # 旧 8 页原型；待按图片 v2 更新
            └── interaction-map.html # 旧页面地图；待按图片 v2 更新
```

> **同步说明（2026-11-05）**：`origin/main @ 2335773` 已包含 BE-001/002/003、CI #10、`docs/agent/13-backend-merge-audit.md`；本分支 `feat/frontend-m0-foundation` 额外持有 07/08/原型/交互地图，尚未合入 main。`frontend/` 仍待 FE-001；`deploy/` 待 OPS-001。`docs/product/` 已有 PRD-lite、IA/流程、设计 tokens、草稿双写、8 页线框与交互地图；`03-page-specs.md` 仍需按 8 个页面填全。下图是完整目标结构。

## 2. 目标文件树

```text
BababoiLearningMachine/
├── AGENTS.md                      # agent 第一入口
├── README.md                      # 给人看的项目说明 + 快速开始
├── .gitignore
├── .gitattributes                 # 统一换行符
├── .editorconfig
├── docs/
│   ├── README.md                  # 文档总索引
│   ├── agent/                     # agent 工程上下文（本目录）
│   ├── product/                   # 产品设计产出
│   └── adr/                       # 架构决策记录
├── frontend/
│   ├── package.json
│   ├── pnpm-lock.yaml
│   ├── vite.config.ts
│   ├── tsconfig.json
│   ├── index.html
│   ├── .env.example
│   ├── public/                    # 静态资源
│   ├── src/
│   │   ├── main.ts
│   │   ├── App.vue
│   │   ├── api/                   # HTTP 客户端、端点、类型（含 questions/subjects 书目目录）
│   │   ├── assets/                # 图片/字体等静态资源
│   │   ├── components/
│   │   │   ├── layout/            # AppShell/AppTopBar/NavTrail/BrandMark/navigation（Calm 顶部 appbar，无 sidebar；NavTrail 展示当前书目/题目层级）
│   │   │   ├── question/          # QuestionCard/TagList/QuestionBookShelf（3D 书架入口 + 书目管理：新增学科/删除到待分类）/QuestionBookDetail（3D 书本详情）/QuestionEntryRow（错题行，首页与错题本共用）/QuestionStemPreview（题干摘要，KaTeX 安全渲染）/QuestionSourceImage（图片题原图+大图）/image/ImageIntakeStage（图片录入三阶段过场）/IntakeChoiceStage（录入方式光球选择）/MathInserter（符号插入器）/MathEditor（渲染态↔源码态混合输入）
│   │   │   ├── practice/          # PracticeQuestionCard/PracticeResultPanel/DueReviewRow（宽行待复习卡）/PracticeLaunchHero（今日队列 + 开始混刷）
│   │   │   ├── stats/             # StatInsightHero（掌握率洞察）/StatsSkeleton/WeakPointList（宽行薄弱点卡）
│   │   │   ├── ai/                # AIGenerationPanel/StreamStatus
│   │   │   ├── upload/            # ImageInput/图片预览/拍照相册入口
│   │   │   └── common/            # EmptyState/ErrorState/Loading/SectionHead（3px 主蓝 + mono 编号的区块头）/CursorOrb
│   │   ├── composables/           # useAuth/useSSE/useImagePicker/usePagination/useCursorOrb/useOrbStatus（全局光球状态源）/useNavTrail（顶栏层级面包屑）
│   │   ├── router/
│   │   ├── stores/
│   │   ├── styles/                # tokens/arco/global
│   │   ├── types/
│   │   ├── utils/                 # markdown/sanitize/format/error/password/passwordReset（FE-040 密码申请校验）/authGuard（登录/改密门禁决策）/redirect（安全回跳）/notebook（3D 本子）/questionBooks（学科书架聚合）/questionStats（近 7 天柱形与薄弱学科）
│   │   └── views/                 # 页面（ForgotPasswordView/FE-040 找回密码；错题本页管理书目；详情页所属错题本切换）
│   ├── tests/                     # Vitest 单测（含 forgot-password/api-errors/auth-guard）
│   └── e2e/                       # Playwright
├── admin/                         # 内部运维台（独立 Vue 3 + Vite + TS + Arco；ADR-005/009）
│   ├── package.json
│   ├── vite.config.ts             # base: '/admin/'；dev 5174；代理 /api
│   ├── index.html
│   ├── .env.example
│   ├── src/
│   │   ├── api/                   # client/admin/types
│   │   ├── router/                # base=/admin/；route: /login、/、/users、/password-requests、/questions、/tasks、/ai-logs、/audit、/alerts、/system
│   │   ├── stores/                # 独立 admin auth（bababoi:admin-token）
│   │   ├── layouts/               # AdminShell
│   │   ├── components/            # AdminPageHeader/AppIcon/MetricCard/StatusTag/TrendChart/MarkdownContent
│   │   ├── utils/                 # markdown + latex（与 frontend 同源的渲染管线）、plainText（列表摘要去标记）
│   │   └── views/                 # Login/Dashboard/Users/PasswordRequests/Questions/Tasks/AiLogs/Audit/Alerts/System
│   └── README.md
├── backend/
│   ├── pyproject.toml
│   ├── uv.lock
│   ├── .python-version            # 3.13
│   ├── .env.example
│   ├── alembic.ini
│   ├── alembic/
│   ├── app/
│   │   ├── main.py
│   │   ├── core/                  # config/security/logging/errors
│   │   ├── db/                    # engine/session/base
│   │   ├── models/                # SQLAlchemy
│   │   ├── schemas/               # Pydantic
│   │   ├── api/v1/                # routers
│   │   ├── services/              # 业务逻辑
│   │   ├── ai/                    # client/prompts/parser/validator/vision
│   │   └── utils/
│   ├── tests/
│   ├── scripts/                   # seed/dev 脚本
│   ├── fixtures/                  # 合成题目/测试数据
│   ├── data/                      # SQLite 文件（gitignore）
│   └── uploads/                   # 上传文件（gitignore）
├── contracts/                     # 前后端共享契约
│   ├── README.md
│   ├── openapi/                   # 后端导出的 openapi.json
│   └── examples/                  # 合成请求/响应示例
├── deploy/
│   ├── docker-compose.yml         # 生产/演示
│   ├── docker-compose.dev.yml     # 本地依赖（MySQL）
│   ├── nginx.conf
│   ├── .env.example
│   ├── README.md                  # 部署/回滚步骤
│   └── scripts/
├── tools/                         # 本地工具，不上传（gitignore）
│   ├── README.md
│   └── opencode-session-monitor/  # 本地会话/子 agent 监控
├── scripts/                       # 跨前后端的开发脚本（可选）
└── .github/
    ├── workflows/
    │   └── ci.yml
    ├── ISSUE_TEMPLATE/
    └── pull_request_template.md
```

## 3. 目录职责

| 目录 | 放什么 | 不放什么 |
|---|---|---|
| `docs/agent/` | 工程上下文、契约、进度、风险、工作流 | 代码、临时笔记、聊天记录 |
| `docs/product/` | PRD、IA/流程、页面规范、设计 tokens、草稿双写、线框/交互地图 | 实现细节、API 字段定义（放 05） |
| `docs/adr/` | 不可逆/跨模块决策 | 日常小决定 |
| `docs/interaction/` | 交互参考 demo（历史参考，非契约） | 业务代码、API 字段定义 |
| `admin/` | 内部运维台（独立 Vue app，进入 11.29 演示）：总览/用户/内容/任务/AI 日志/审计/密码申请 | 学生端功能、教师端、密钥、完整 RBAC |
| `frontend/src/api/` | Axios 实例、端点函数、请求/响应类型、CSRF Cookie 读取（`csrf.ts`） | 业务组件、页面状态 |
| `frontend/src/components/` | 可复用展示/交互组件 | 页面级数据请求（放 views/composables） |
| `frontend/src/components/common/` | 共享 UI（PageHeader/Empty/Error/Loading/Markdown/Tag/CursorOrb 光标光球） | 业务组件、API 调用 |
| `frontend/src/components/home/` | 首页工作台、7 天曲线、3D 小纸（Three.js） | 页面级数据请求（放 views/composables） |
| `frontend/design-lab/` | 首页/按钮/题型/分块/光标球设计稿（静态，不参与构建；索引见 `README.md`，光标球规则见 `cursor-orb.md`） | 生产代码、后端接口 |
| `frontend/src/components/upload/` | 图片上传、预览、手机拍照/相册入口 | 业务 API 编排（放 views/composables） |
| `frontend/src/components/settings/` | 设置页独立表单卡（账号安全/修改密码） | 页面级数据请求（放 views/composables） |
| `frontend/src/views/` | 路由页面，负责编排数据与组件 | 大段可复用 UI（拆到 components） |
| `frontend/src/stores/` | 跨页面状态（auth、ui） | 只在一个组件用的局部状态 |
| `frontend/src/composables/` | 可复用逻辑（SSE、分页、异步状态、光标光球渲染） | 纯展示 |
| `frontend/src/utils/` | 纯函数（markdown、sanitize、format、password 校验） | 有副作用的业务逻辑 |
| `backend/app/api/v1/` | 路由、参数校验、鉴权、调用 service | SQL、业务规则 |
| `backend/app/services/` | 业务规则、事务、AI 编排 | HTTP 细节 |
| `backend/app/models/` | SQLAlchemy 模型 | 业务逻辑 |
| `backend/app/schemas/` | Pydantic 请求/响应 | ORM 模型 |
| `backend/app/ai/` | LLM 客户端、prompt、解析、校验、DeepSeek 识图 | 路由、DB 查询 |
| `backend/fixtures/` | 合成题目/测试数据 | 真实学生题目/图片 |
| `backend/tests/` | pytest 单测/集成测试 | 真实 LLM 调用 |
| `contracts/` | OpenAPI、请求/响应示例 | 业务逻辑、密钥 |
| `deploy/` | compose、nginx、部署脚本、环境变量模板 | 业务代码 |
| `scripts/` | 跨端开发脚本（seed、检查） | 生产密钥 |
| `.github/` | CI、Issue/PR 模板 | 业务代码 |

## 4. 命名规范

| 类型 | 规范 | 示例 |
|---|---|---|
| Vue 组件 | PascalCase | `QuestionCard.vue`、`AIGenerationPanel.vue` |
| 页面 | `XxxView.vue` | `QuestionListView.vue` |
| composable | `useXxx.ts` | `useSSE.ts` |
| store | `useXxxStore.ts` | `useAuthStore.ts` |
| API 文件 | 领域名 | `questions.ts`、`auth.ts` |
| Python 模块 | snake_case | `question_service.py` |
| Python 类 | PascalCase | `QuestionService` |
| 数据库表 | snake_case 复数 | `generated_questions` |
| API 路径 | 复数、kebab/小写 | `/generated-questions` |
| 环境变量 | UPPER_SNAKE | `LLM_API_KEY` |
| 分支 | `feat/`、`fix/`、`docs/`、`chore/` | `feat/frontend-question-list` |
| 任务 ID | 前缀-三位数字 | `FE-012`、`BE-007` |

## 5. 文件放置决策树

```text
我要新增一个文件
├─ 是文档？
│   ├─ 给 agent/团队看的工程上下文 → docs/agent/
│   ├─ 产品设计 → docs/product/
│   └─ 不可逆技术决策 → docs/adr/
├─ 是前端代码？
│   ├─ 页面 → frontend/src/views/
│   ├─ 可复用 UI → frontend/src/components/<领域>/
│   ├─ HTTP 请求/类型 → frontend/src/api/
│   ├─ 跨页面状态 → frontend/src/stores/
│   ├─ 复用逻辑 → frontend/src/composables/
│   ├─ 纯函数 → frontend/src/utils/
│   └─ 样式/tokens → frontend/src/styles/
├─ 是前后端共享契约？
│   ├─ OpenAPI → contracts/openapi/
│   └─ 请求/响应示例 → contracts/examples/
├─ 是后端代码？
│   ├─ 路由 → backend/app/api/v1/
│   ├─ 业务逻辑 → backend/app/services/
│   ├─ ORM 模型 → backend/app/models/
│   ├─ 请求/响应 schema → backend/app/schemas/
│   ├─ AI 相关 → backend/app/ai/
│   └─ 配置/安全/日志 → backend/app/core/
├─ 是部署/环境？
│   ├─ compose/nginx/部署脚本 → deploy/
│   └─ CI/Issue/PR 模板 → .github/
└─ 是参考材料？
    └─ Resource/（只读，不修改）
```

**不确定时**：先在 `docs/agent/06-file-tree.md` 里补一行说明，再建文件；不要新建顶层目录。

## 6. 不要提交/不要手改

| 路径 | 原因 |
|---|---|
| `frontend/node_modules/`、`frontend/dist/` | 依赖/构建产物 |
| `backend/.venv/`、`__pycache__/`、`.pytest_cache/` | 虚拟环境/缓存 |
| `backend/data/*.db` | 本地数据库 |
| `backend/uploads/` | 用户上传文件 |
| `.env`、`deploy/.env` | 密钥 |
| `Resource/` | 本地只读参考资料；**不上传仓库**（版权/体积） |
| `tools/` | 本地工具（会话监控等）；**不上传仓库** |
| `.omo/` | agent 会话状态；本机使用 |
| `*.log` | 日志 |
| `frontend/src/api/types.ts`（如果由 OpenAPI 生成） | 生成文件；改契约后重新生成 |

> `.gitignore` 必须在 M0 建好；不确定时先跑 `git status` 看有没有敏感文件。

## 7. 根目录文件说明

| 文件 | 作用 | 谁维护 |
|---|---|---|
| `AGENTS.md` | agent 入口、硬性规则、必读顺序 | 霹雳马桶 |
| `README.md` | 项目简介、快速开始、目录说明、演示地址 | 两人 |
| `.gitignore` | 忽略依赖/产物/密钥/数据 | 人机 |
| `.gitattributes` | 统一 LF；Windows 脚本可用 CRLF | 人机 |
| `.editorconfig` | 缩进/编码/换行 | 两人 |
| `docs/README.md` | 文档总索引 | 霹雳马桶 |

### 7.1 Resource 目录约定

- `Resource/` 是**本地只读参考资料**，不提交到 GitHub。
- 仓库里的 `docs/agent/10-resources.md` 保留摘要和引用；需要原文时向霹雳马桶索取，或放团队网盘。
- 新环境 clone 后没有 `Resource/` 是正常的；不要因为文档里的路径找不到就报错。
- 不要把 docx 转成图片/文本后提交；只保留自己写的摘要。

## 8. Windows 开发注意

- 仓库统一 UTF-8；`.gitattributes` 设置 `* text=auto eol=lf`，避免 CRLF 噪声。
- 路径拼接用 `pathlib`（Python）/`node:path`（前端），不要手写 `\`。
- SQLite 文件路径用相对路径 `./data/app.db`，不要写死 `G:\...`。
- Docker Desktop 需要 WSL2；MySQL 容器端口映射到 `127.0.0.1:3306`。
- 项目统一 Python 3.13；用 `uv python install 3.13` + `.python-version` 固定 3.13；不要依赖系统 Python 直接跑。

## 9. 目录变更规则

1. 新增顶层目录：必须更新本文件 + `AGENTS.md` + `docs/README.md`，并在 PR 说明原因。
2. 新增 `frontend/src/components/<领域>/`：在本文件第 3 节补一行职责。
3. 新增后端模块：在 `05-architecture.md` 第 9 节补分层说明。
4. 移动文件：先全局搜索引用，再移动；PR 里单独一个 commit，避免和功能改动混在一起。
5. 删除文件：确认没有引用/测试依赖；删除后在 PR 说明。
