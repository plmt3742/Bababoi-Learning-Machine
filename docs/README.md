# 项目文档总索引

本目录分三层：

| 目录 | 用途 | 谁维护 |
|---|---|---|
| `docs/agent/` | 给 AI agent 和人快速加载的工程上下文：项目信息、目标、进度、待办、架构、文件树、工作流、风险、资料 | 两人共同维护 |
| `docs/product/` | 产品设计产出：PRD、信息架构与流程、页面规范、设计系统 | 两位开发共同负责，产品评审参与 |
| `docs/adr/` | 架构决策记录（Architecture Decision Record） | 提出决策的人 |

## 从哪里开始

- **第一次进入项目**：[agent/00-context.md](agent/00-context.md)
- **看当前要做什么**：[agent/03-roadmap.md](agent/03-roadmap.md) + [agent/04-todos.md](agent/04-todos.md)
- **写代码前**：[agent/05-architecture.md](agent/05-architecture.md) + [agent/06-file-tree.md](agent/06-file-tree.md)
- **做设计前**：[agent/08-design-playbook.md](agent/08-design-playbook.md) + [product/README.md](product/README.md)
- **查风险/答辩**：[agent/09-risks.md](agent/09-risks.md)
- **查资料/术语**：[agent/10-resources.md](agent/10-resources.md)
- **切换会话/换 agent**：[agent/11-agent-handoff.md](agent/11-agent-handoff.md)

## 文档清单

### Agent 上下文

| 文件 | 内容 | 何时读 |
|---|---|---|
| [agent/README.md](agent/README.md) | agent 加载策略、维护规则、状态图例 | 第一次让 agent 接手任务 |
| [agent/00-context.md](agent/00-context.md) | 一页纸速览：项目、团队、栈、当前阶段、下一步 | 每次新会话 |
| [agent/01-project.md](agent/01-project.md) | 项目定义：背景、用户、范围、非目标、约束、开放问题 | 需要判断“该不该做” |
| [agent/02-goals.md](agent/02-goals.md) | 产品/技术/交付目标、验收标准、指标 | 需要判断“做到什么程度算完成” |
| [agent/03-roadmap.md](agent/03-roadmap.md) | 时间线、里程碑、当前进度、周计划 | 每次开工/收工 |
| [agent/04-todos.md](agent/04-todos.md) | 按角色和优先级拆分的任务，含 ID/验收标准 | 领取任务/同步进度 |
| [agent/05-architecture.md](agent/05-architecture.md) | 系统架构、技术选型、数据模型、API 契约、AI 流水线 | 写前后端代码前 |
| [agent/06-file-tree.md](agent/06-file-tree.md) | 目标文件树、目录职责、命名规范、文件放置决策树 | 新建文件/目录前 |
| [agent/07-workflow.md](agent/07-workflow.md) | Git/PR/评审/联调/部署/测试/会议/DoD | 第一次提交前 + 每周复盘 |
| [agent/08-design-playbook.md](agent/08-design-playbook.md) | 原型设计、工作流设计、交付物、检查清单、答辩准备 | 设计阶段 |
| [agent/09-risks.md](agent/09-risks.md) | 风险登记册 + 实现注意事项 + 演示兜底 | 每周复盘 + 答辩准备 |
| [agent/10-resources.md](agent/10-resources.md) | 本地资料、docx 摘要、外部链接、术语表 | 查资料 |
| [agent/11-agent-handoff.md](agent/11-agent-handoff.md) | 新会话交接提示词、角色模板、交接检查 | 切换会话/换 agent |
| [agent/12-backend-alignment.md](agent/12-backend-alignment.md) | 后端对接结果：队列、图片 v2、PRD、分支合并决策 | 后端对接 / M0 契约确认 |
| [agent/13-backend-merge-audit.md](agent/13-backend-merge-audit.md) | 后端合并审查、未合并分支 review、CI 方案 | 合并审查 / 交接 |
| [agent/14-generation-three-segments-reply.md](agent/14-generation-three-segments-reply.md) | 三段并发生成：Q1–Q7、PRD/05 改动、图片实测回复 | 三段并发 / 生成链路 |
| [agent/15-backend-sync-20261106.md](agent/15-backend-sync-20261106.md) | 后端对接同步：已合 PR、下一步、接口确认 | 后端对接 / 联调 |
| [agent/16-three-segments-frontend-review.md](agent/16-three-segments-frontend-review.md) | （已归档）三段并发落地结论：判据/同函数式/#38 让位/迁移核对 + 后端处置记录 | 三段并发 / 生成链路（历史） |
| [agent/17-image-intake-alignment.md](agent/17-image-intake-alignment.md) | （已归档）图片录入接口对齐结论：三字段/三条规则/验收 + 后端处置记录 | 图片录入 / 联调（历史） |
| [agent/18-backend-unfinished-api-sync-20261107.md](agent/18-backend-unfinished-api-sync-20261107.md) | 后端未完成接口设计同步：题型开关/三题型 PATCH/统计/草稿/BYOK/两步识图/seed/OpenAPI/staging；当前 SQLite、上云 MySQL | 后端实现 / 联调 / 上云前 |
| [agent/19-project-stage-report-20261107.md](agent/19-project-stage-report-20261107.md) | 阶段性汇报：完成度、可演示范围、未完成项、风险与下一步（不含任务编号） | 汇报 / 交接 / 答辩准备 |
| [agent/20-three-segment-contract-sync-20261110.md](agent/20-three-segment-contract-sync-20261110.md) | 三段并发契约同步 + PR #58/#60 回馈：target_index/difficulty、1–3 段、strict 已补 generate_v3、种子已补 generation_task | 三段并发 / 联调 / 演示种子 |
| [agent/21-backend-handoff-20261110.md](agent/21-backend-handoff-20261110.md) | 后端优先开工对接单：10 步顺序（#60/#58/统计/草稿/OpenAPI/staging/种子/P1）、前端所需接口契约、验收清单 | 后端排期 / 前端切真实接口 / staging 与演示准备 |
| [agent/22-backend-review-20261111.md](agent/22-backend-review-20261111.md) | 后端 5 个 open PR 的 review 对接单：1 个阻断（种子 env）、各 PR 应修项与行号、合并顺序、待拍板口径、回执模板 | 后端合并前 / 联调复核 |
| [agent/23-backend-handoff-20261113.md](agent/23-backend-handoff-20261113.md) | 合并后的后端对接单：前端已实测清单、必须保持的契约（时间/错误码/各接口）、BYOK 接口形状、识图两步、种子题型、部署确认、待拍板 | 后端继续开发 / 部署前对齐 / 演示准备 |
| [agent/24-staging-handoff-20261117.md](agent/24-staging-handoff-20261117.md) | Staging 更新与真接口回归对接单：现状、备份、后端镜像、前端 dist、15 步回归、BYOK 核对、回滚与排障 | staging 更新 / 演示前真接口回归 / 部署排障 |
| [agent/25-frontend-tasks-20261117.md](agent/25-frontend-tasks-20261117.md) | 前端任务单：识图强刷、BYOK 免重填、503 降级、页内进度、413 文案、LaTeX 预览、15 步回归 | 前端排期 / 演示前收口 |
| [agent/26-password-api-handoff-20261121.md](agent/26-password-api-handoff-20261121.md) | 密码接口对接单：改密（FE-038/BE-029）+ 线上密码申请/审批（BE-030，ADR-010） | 后端实现改密/密码申请前；前端接 `/forgot-password` 前 |
| [agent/27-ui-review-20261121.md](agent/27-ui-review-20261121.md) | UI 评审清单（20 张截图）：前端 9 项已做、后端 5 项、决策 3 项 | 处理评审项 / 前后端分工 |
| [agent/28-style-safe-ui-handoff-20261128.md](agent/28-style-safe-ui-handoff-20261128.md) | Style-safe UI：原版视觉/logo 约束、小纸资产口径、详情/练习改动、未完成页面与新会话提示词 | 新会话接手 / 继续逐页重构 |
| [agent/28-admin-console.md](agent/28-admin-console.md) | 管理端规划与后端对接：监控、审计、任务/AI、内容、线上密码申请审批、数据模型/API/分期 | 开发/联调管理端前；评审监控与审计时 |
| [agent/31-frontend-issue-plan.md](agent/31-frontend-issue-plan.md) | 前端 issue 专项计划：#110/#113 演示前修复、#111/#112/#108 体验增强、#109/#107/#105 功能与依赖决策 | 处理前端评审 issue / 演示前收口 |
| [agent/32-frontend-backend-requirements-20261203.md](agent/32-frontend-backend-requirements-20261203.md) | 前端 → 后端需求交接：学生端 P1 字段/聚合、管理端 8 个缺失端点、验收与实现顺序 | 后端排期 / 联调 / 判断字段该不该做 |

### 产品设计

| 文件 | 内容 | 状态 |
|---|---|---|
| [product/README.md](product/README.md) | 设计产出索引与当前状态 | 有效 |
| [product/01-prd-lite.md](product/01-prd-lite.md) | 一页纸 PRD 速览（大学理科、闭环、P0/P1/P2、指标） | 已定稿 |
| [product/开源项目调研.md](product/开源项目调研.md) | 11 个开源项目参考；答辩/PPT 素材 | 归档 |
| [product/02-ia-and-flows.md](product/02-ia-and-flows.md) | 信息架构、sitemap、3 条核心流程、AI 状态机 | 已定稿 |
| [product/03-page-specs.md](product/03-page-specs.md) | 页面规范模板（8 个核心页面 + 4.6.1 忘记密码；示例+要点已填） | 部分完成 |
| [product/04-design-system.md](product/04-design-system.md) | 设计 tokens + 组件清单 + 状态矩阵 | 已定稿 |
| [product/05-ue-spec.md](product/05-ue-spec.md) | UE 稿/交互地图规范与模板 | 模板 |
| [product/06-draft-dual-write.md](product/06-draft-dual-write.md) | 草稿：服务端 + localStorage 双写、接口、冲突处理 | 已定稿 |
| [product/07-page-drafts.md](product/07-page-drafts.md) | 8 个关键页面的线框级设计 | 已定稿（待按图片 v2 更新） |
| [product/08-interaction-map.md](product/08-interaction-map.md) | 页面交互地图、跳转关系、数据流、状态机 | 已定稿（待按图片 v2 更新） |
| [product/drafts/prototype.html](product/drafts/prototype.html) | 可本地打开的页面原型（8 页线框） | 旧框题版；待更新 |
| [product/drafts/interaction-map.html](product/drafts/interaction-map.html) | 可本地打开的页面地图（HTML，点击页面框打开原型） | 旧框题版；待更新 |

### 架构决策

| 文件 | 内容 | 状态 |
|---|---|---|
| [adr/README.md](adr/README.md) | ADR 索引与写法 | 有效 |
| [adr/ADR-000-template.md](adr/ADR-000-template.md) | ADR 模板 | 模板 |
| [adr/ADR-001-tech-stack.md](adr/ADR-001-tech-stack.md) | 技术栈确认（含与 docx 的差异） | Accepted |
| [adr/ADR-002-mvp-scope.md](adr/ADR-002-mvp-scope.md) | MVP 范围与 P0/P1/P2 | Proposed |
| [adr/ADR-003-image-input-vision.md](adr/ADR-003-image-input-vision.md) | 图片输入：DeepSeek 多模态直读，不做独立 OCR | Accepted |
| [adr/ADR-004-image-text-extraction.md](adr/ADR-004-image-text-extraction.md) | 图片录入：用户裁剪 + 文本提取 + 多题条目 | Accepted |
| [adr/ADR-005-admin-console.md](adr/ADR-005-admin-console.md) | 独立 admin 管理端（P1 内部运维台；演示范围由 ADR-009 修订） | Accepted |
| [adr/ADR-006-three-segment-generation.md](adr/ADR-006-three-segment-generation.md) | 生成链路改为「三段并发，每段 1 道」 | Accepted |
| [adr/ADR-007-user-ai-key.md](adr/ADR-007-user-ai-key.md) | 用户自带 AI API Key（BYOK）设置 | Accepted |
| [adr/ADR-008-generated-type-consistency-toggle.md](adr/ADR-008-generated-type-consistency-toggle.md) | 生成题题型一致性改为用户设置开关 | Accepted |
| [adr/ADR-009-admin-in-demo.md](adr/ADR-009-admin-in-demo.md) | 管理端进入 11.29 演示 | Accepted |
| [adr/ADR-010-scope-roles-types-subjects-stages.md](adr/ADR-010-scope-roles-types-subjects-stages.md) | 范围边界：角色 / 题型 / 学科 / 学段 | Accepted |
| [adr/ADR-011-mermaid-rendering.md](adr/ADR-011-mermaid-rendering.md) | 解析与答案中的 Mermaid 图形渲染（动态加载 + strict + DOMPurify） | Accepted |

## 状态图例

| 标记 | 含义 |
|---|---|
| `TODO` | 未开始 |
| `DOING` | 进行中 |
| `DONE` | 已完成 |
| `BLOCKED` | 被阻塞，需在每日同步中提出 |
| `DEFERRED` | 明确延期/不做，附原因 |
| `PROPOSED` | 待团队确认 |
| `ACCEPTED` | 已确认 |

## 文档维护规则

1. **小文件优先**：单个文档尽量控制在 300 行以内；架构/风险等核心长文档可到 600+ 行，但必须按节加载，不要整篇塞进上下文。
2. **单一事实来源**：任务状态以 `04-todos.md` + GitHub Issues 为准；API 以 OpenAPI 为准；范围以 `01-project.md` 为准。
3. **先改文档再改代码**：涉及 API、数据模型、目录结构的改动，PR 中必须同时更新文档。
4. **里程碑结束必须更新**：`00-context.md`、`03-roadmap.md`、`04-todos.md` 的状态与“下一步”。
5. **决策留痕**：不可逆或影响两人的决策写 ADR，不要只留在聊天记录里。
6. **不要复制大段 docx**：`10-resources.md` 只放摘要和链接，原文留在 `Resource/`。

## 变更记录

| 日期 | 变更 | 变更人 |
|---|---|---|
| 2026-11-04 | 初始化文档体系 | 霹雳马桶 / agent |
| 2026-11-04 | 确认大学理科、DeepSeek 多模态识图、数据库 schema 归人机；新增 ADR-003、11-agent-handoff、.gitignore | 霹雳马桶 / agent |
| 2026-11-05 | 同步产品设计状态：01/02/04/06/07/08 已定稿，03 部分完成，原型可用；补充 12-backend-alignment | 霹雳马桶 / agent |
| 2026-11-05 | 同步 origin/main：补 13-backend-merge-audit；新增 ADR-004 图片文本提取 v2；后端通知 issue #13 | 霹雳马桶 / agent |
| 2026-11-06 | 新增 16-three-segments-frontend-review（三段并发对接记录入库）与 ADR-006 三段并发；05 升 v0.5.1、04 补 BE-021/BE-022 | 人机 / agent |
| 2026-11-06 | 同步前端进度：FE-009/019（PR #19）与全量 Calm Academic 视觉覆写（PR #21）已合入 main；旧 PR #20 关闭；更新 00/03/04/11 + 04 design system + 02/06/07 + frontend README | 霹雳马桶 / agent |
| 2026-11-06 | 新增 ADR-005：独立 `admin/` 为 P1 内部运维台，不进入 11.29 演示（2026-11-27 由 ADR-009 修订为进入演示）；同步 01-project/06-file-tree/README/AGENTS | 霹雳马桶 / 人机 |
| 2026-11-06 | 会话交接同步：main @ 7ee6029；前端 FE-001~024 页面完成；后端剩余 BE-014/BE-018/BE-013/BE-020/ADR-006；新增 ADR-007 BYOK | 霹雳马桶 / agent |
| 2026-11-07 | 新增 18 后端未完成接口设计同步（当前 SQLite、云上 MySQL；BE-025/026/013/018/020/024/008/009/OPS） | 霹雳马桶 / agent |
| 2026-11-07 | 新增 19 项目阶段性汇报（完成度/可演示范围/未完成项/风险/下一步） | 霹雳马桶 / agent |
| 2026-11-10 | 新增 20 三段并发契约同步（PR #58/#60 回馈）；05 §6.4/§7.3 更正 target_index/难度独立与 strict 需 generate_v3；04/18/19/PRD/ADR-008 同步 | 霹雳马桶 / agent |
| 2026-11-10 | 新增 21 后端优先开工对接单：后端 10 步顺序、统计/草稿/偏好/BYOK/三段生成/识图契约与验收清单，供前端逐接口切换 | 霹雳马桶 / agent |
| 2026-11-11 | 新增 22 后端产出 review 对接单：#63 阻断（env 读取）、#58/#62/#64/#65 应修项、合并顺序与待拍板口径 | 霹雳马桶 / agent |
| 2026-11-11 | 22 补"已确认无问题/安全扫描"；04 新增 FE-032~035 联调任务并同步后端 PR 状态；00 更新当前状态与下一步 | 霹雳马桶 / agent |
| 2026-11-27 | 新增 28 管理端规划与后端对接、ADR-009（管理端进入 11.29 演示）；同步 ADR-005/README/AGENTS/00/04/06/11/管理端 README 的演示口径 | 霹雳马桶 / agent |
| 2026-11-28 | #116 review 整改：演示档位/依赖链对齐，密码重置状态机/过期错误码/pending 唯一约束，05 表数 15（含 admin 3 张），26/06/入口文档同步 | 霹雳马桶 / agent |
| 2026-12-03 | 新增 32 前端 → 后端需求交接；FE-040/强制改密/413/503 前端收口完成 | 霹雳马桶 / agent |
