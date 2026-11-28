# frontend

Vue 3 + Vite + TypeScript + Arco Design Vue。

> 状态（2026-11-15）：FE-001 ~ FE-037 已完成；FE-036/037（排队取消 + 重新分析 + 去 3 道上限）在 PR 待合，其余已合。
> 真接口联调已打通练习 / 图片 / 草稿 / 统计 / 任务（契约冒烟通过），BYOK 已随后端 #73 合并；
> 生成偏好随后端 #58 合入 main，设置页可直接联调。
> 应用壳、路由、设计 tokens、API client、Mock API、登录/注册与路由守卫、错题录入/列表/详情、
> 练习、统计、三种题型编辑器、图片裁剪与多题条目、草稿双写、三段并发生成 UI、首页学习概览、
> 个人设置（BYOK）均已可用。
> 2026-11-29 首页工作台专项优化：01-04 发丝线分区、实时时钟、题型/章节/知识点、48px 箭头操作区、
> Three.js 3D 小纸、7 天曲线与透明品牌 favicon；设计稿在 `design-lab/`。

## 技术栈（实际安装版本）

| 依赖               | 版本                           |
| ------------------ | ------------------------------ |
| Vue                | 3.5.44                         |
| Vite               | 8.3.5                          |
| TypeScript         | 5.9.3（strict）                |
| Arco Design Vue    | 2.59.0                         |
| Vue Router         | 4.6.4                          |
| Pinia              | 3.0.4                          |
| Axios              | 1.21.0                         |
| axios-mock-adapter | 2.1.0（devDependency）         |
| markdown-it        | 15.0.3                         |
| KaTeX              | 0.19.1                         |
| Mermaid            | 12.3.0（仅 mermaid 围栏时动态加载） |
| DOMPurify          | 3.4.17                         |
| Three.js           | 0.170.0（首页 3D 小纸；@types/three 0.170.0） |
| ESLint             | 10.14.0（flat config）         |
| Prettier           | 3.9.10                         |
| 组件自动导入       | unplugin-vue-components 32.1.0 |

## 环境要求

- Node.js ≥ 22.12（实测 v22.22.3）
- pnpm ≥ 9（实测 v11.7.0；`pnpm-lock.yaml` 为 lockfileVersion 9.0）
- 后端默认运行在 `http://127.0.0.1:8000`

## 常用命令

```bash
pnpm install       # 安装依赖
pnpm dev           # 开发服务器 http://127.0.0.1:5173
pnpm build         # vue-tsc 类型检查 + 生产构建（输出 dist/）
pnpm preview       # 预览生产构建
pnpm lint          # ESLint（0 warning）
pnpm lint:fix      # ESLint 自动修复
pnpm typecheck     # vue-tsc --noEmit
pnpm format        # Prettier 写入
pnpm format:check  # Prettier 检查
```

## 环境变量与代理

复制 `.env.example` 为 `.env.local` 后按需修改：

```dotenv
VITE_API_BASE_URL=/api/v1
VITE_USE_MOCK=true
```

- 开发时 Vite 将 `/api` 代理到 `http://127.0.0.1:8000`（见 `vite.config.ts`）。
- 后端接口前缀是 `/api/v1`，例如 `GET /api/v1/health`。
- `VITE_USE_MOCK` 仅在开发环境生效：默认开启内存 Mock；设为 `false` 时走真实后端。
- Mock 通过 `axios-mock-adapter` 挂在共享 Axios 实例上，入口为
  `src/api/mocks/index.ts`，由 `main.ts` 动态导入，不会进入生产包。
- 前端只放 API 基地址；任何密钥、LLM Key 都不能进入前端环境变量。

## 登录与 Mock

- 演示账号：`student01`；口令由后端 `DEMO_PASSWORD` 注入，真值见演示手册（本地未设置时仍为 `password123`）。
- `/login` 支持登录/注册（注册成功自动登录）；登录后跳转到合法的 `redirect`
  或首页，`redirect` 只允许站内绝对路径。
- token 存放在 `localStorage` 的 `bababoi:token`；刷新时通过 `GET /auth/me`
  恢复用户，token 失效会清空登录态并回到 `/login`。
- 受保护页面通过 `meta.requiresAuth` + 全局路由守卫拦截；任意接口返回 401 会
  触发统一的清 token / 跳登录处理。
- Mock 覆盖：认证、错题 CRUD/筛选、创建后的分析任务、相似题生成任务、任务列表/重试/取消、
  重新分析、草稿 GET/PUT/DELETE、练习记录创建/列表。Mock 数据在内存中，刷新后新增数据会重置
  （演示账号保留）；种子题 101 自带 3 道生成题。
- Mock 任务时间线：`queued → running` 约 900ms，`running → done` 约 2400ms，接口统一
  320ms 延迟。`quiz` 任务完成后会为父题替换/创建 3 道 `generated_questions`，因此
  102/104 生成后轮询即可看到题卡；`analysis` 任务完成后补全通用分析。种子数据中的
  进行中任务也会按同一时间线推进，便于任务中心演示；`canceled` 是终态，不再推进。

## 路由

使用 `createWebHistory`，每个路由通过 `meta.title` 同步浏览器标题。

| 路径             | 页面                         | 布局     |
| ---------------- | ---------------------------- | -------- |
| `/login`         | 登录/注册                    | 独立页   |
| `/`              | 首页学习概览                 | AppShell |
| `/questions`     | 错题列表（筛选/搜索/分页）   | AppShell |
| `/questions/new` | 录入错题（文本/图片）        | AppShell |
| `/questions/:id` | 错题详情（分析/生成题/编辑/删除） | AppShell |
| `/questions/:id/edit` | 编辑错题（完整三题型） | AppShell |
| `/tasks` | 任务中心（列表/筛选/重试） | AppShell |
| `/practice/:id?` | 练习（`id` 可选）            | AppShell |
| `/stats`         | 统计/概览（P1）              | AppShell |
| `/settings`      | 个人设置 / 重置密码 / AI Key / 生成偏好 | AppShell |
| 其余路径         | 404                          | AppShell |

## 错题页面（FE-007 / FE-008）

- **录入 `/questions/new`**：桌面两栏（左侧题干/答案/解析，右侧学科/章节/标签），
  移动端单栏；学科必选、题干必填且 ≤5000 字；保存调用 `POST /questions`，
  成功后跳转详情并提示分析任务已入队。三种题型使用统一编辑器。
- **编辑 `/questions/:id/edit`**：复用录入页的完整三题型编辑器，可改题干/答案/解析/
  学科/章节/标签/选项/空位；保存调用 `PATCH /questions/{id}`。后端尚未支持题型结构
  编辑时会明确提示，不静默丢改动。
- **列表 `/questions`**：卡片列表，关键词搜索 300ms 防抖，学科/标签/掌握状态筛选与
  URL query 同步；分页默认 20 条。区分空账号与筛选无结果，错误可重试。
- **详情 `/questions/:id`**：按“原题 → AI 分析 → 生成进度 → 生成题 → 下一步”纵向排列；
  答案/解析默认折叠，分析进行中显示等待、失败可重试、已取消时可「重新分析」；生成相似题调用
  `POST /questions/{id}/generate` 后自动开始轮询，完成后自动刷新题卡；删除使用
  Arco Modal 二次确认。

## AI 任务轮询与任务中心（FE-009 / FE-019）

- `src/composables/useTaskPolling.ts` 封装 `GET /tasks` 轮询：同一时间只允许一个请求，
  组件卸载 / `reset` 后忽略迟到响应。
- 详情页用 `question_id` 过滤，每 **1.5s** 轮询；任务中心跨题展示，每 **2s** 轮询。
- 只要有 `queued` / `running` 任务就继续轮询；全部进入 `done` / `failed` / `canceled` 后自动停止。
- 手动「停止等待」只暂停本页刷新，服务器任务继续；超过 **120s** 仍未结束会显示慢任务提示。
- 详情页在分析/生题任务完成后自动 `GET /questions/{id}?include=generated`，无需手动刷新；
  失败的 `analysis` / `quiz` 任务可原地重试并恢复轮询；已取消的分析可「重新分析」。
- 任务中心包含状态筛选（全部/排队中/生成中/完成/失败/已取消）、任务行（任务号、阶段、状态、
  题目链接、创建时间、错误信息、失败重试、排队取消）与草稿行（`GET /drafts/me`，有草稿时链接到
  `/questions/new`）。展开三段后可单独取消排队段，已取消的段可「重新生成该段」。
- P0 不接 SSE；进度只走 `/tasks` 轮询。

## Markdown 与公式（FE-010）

- `src/components/common/MarkdownRenderer.vue` 封装
  `markdown-it + KaTeX + DOMPurify`，`html: false`，渲染结果统一过 DOMPurify。
- 支持行内 `$...$` 与块级 `$$...$$`；KaTeX 解析失败时保留可读源码，不出现空白。
- 支持 ```mermaid 围栏按需渲染为 SVG（`securityLevel: strict` + DOMPurify）；失败时保留源码与提示，不影响正文。主包不加载 Mermaid。
- 外链自动加 `target="_blank"` 与 `rel="noopener noreferrer"`。
- 样式覆盖集中在组件 scoped `:deep()` 中，组件样式只消费 `var(--token)`。

## 共享状态组件（FE-012）

- `EmptyState`：标题/描述/主操作，支持 `compact` 紧凑变体。
- `ErrorState`：错误标题、ApiError 消息、错误码与重试事件。
- `LoadingSkeleton`：`list` / `detail` / `card` 三种骨架，列表与详情页已接入。

## 设计系统

- `src/styles/tokens.css`：颜色、字体、间距、圆角、阴影、断点、布局尺寸。
- `src/styles/arco-theme.css`：把 Arco 的 RGB 通道变量（`--arcoblue-1..10` 等）映射到 tokens。
- `src/styles/global.css`：reset、字体、焦点样式、`prefers-reduced-motion`。
- 组件样式只消费 `var(--token)`；原始色值只允许出现在 `tokens.css`。
- 设计来源：`docs/product/04-design-system.md`。

### 视觉方向（2026-11-06 最终：Calm Academic）

- **唯一基准**：`calm-academic/index.html` 的四屏（错题列表 / 录入 / 详情 / 任务中心）。不再做 Studio 混搭。
- **AppShell**：桌面顶部 appbar + 1140px 纸面 frame + 32px 内边距，无侧边栏；移动端 52px appbar + 底部 4 项快捷导航。
- **纸面语言**：白纸/浅灰、1px hairline、8px 卡片圆角、10px frame 圆角、近零阴影、单一 Arco 蓝。
- **字号**：14px UI 下限，15px 控件，16px 题干/正文，18px 面板标题，28px 页面标题。
- **详情**：300px 右侧「处理进度」sticky 栏；原题 / AI 分析 / 相似题为纸张面板；生成题用 01/02/03 大号编号。
- **录入**：1fr + 320px 两栏，题干编辑/预览，右侧题目信息与保存说明，sticky 操作卡。
- **任务中心**：5 列纸面列表，失败行 tinted + 行内错误/重试，筛选不吸顶。

> Arco 组件通过 `unplugin-vue-components` + `ArcoResolver({ sideEffect: true })` 按需自动导入；
> `src/types/components.d.ts` 是自动生成的组件类型声明。新增 Arco 组件后重新运行
> `pnpm dev` / `pnpm build` 即可更新。

## 应用壳

- `src/components/layout/AppShell.vue`：Calm 纸面 frame + 顶部 appbar + 内容区；桌面无侧边栏。
- `src/components/layout/AppTopBar.vue`：品牌（BrandMark + Bababoi + 错题学习机）、错题本 / 录入错题 / 任务中心导航、用户菜单。
- `< 768px`：appbar 收为品牌 + 当前页；底部快捷导航为 首页 / 错题 / 录入 / 任务 / 练习，内容预留 safe-area。
- 首页 `/`、统计、设置均已实现；统计/设置属于 P1，不在主 appbar 中占位。

## 首页学习工作台（2026-11-29 专项优化）

- `components/home/HomeLearningWorkbench.vue`：01-04 发丝线编号分区；实时时钟；科目/题型/时间/章节/知识点；
  48px 箭头操作区（指针跟随 ±3px，点击只在按钮内部梭出后跳转）；最近聚焦题目卡；空/错降级。
- `components/home/HomeMascot.vue`：Three.js 0.170 挤出卡片，与 `docs/product/drafts/mascot-3d` 同款几何/贴图；
  指针跟随、眼睛跟随、轻微水平拖动、分栏线遮罩；仅首页组件加载，不引 OrbitControls。
- `components/home/HomePulseChart.vue` + `utils/pulse.ts`：近 7 天曲线、遮罩式左向右绘制、悬停浮层；
  `tests/pulse-chart.test.ts` 覆盖坐标/刻度/路径。
- `design-lab/`：分块 V1/V2/V3、题型卡、按钮与 3D 小纸状态设计稿（静态，不参与生产构建）。
- favicon 使用 3×3 品牌点阵，透明背景。

## 当前目录

```text
src/
├── main.ts              # pinia → mock(dev) → auth restore → router → mount
├── App.vue
├── api/                 # client/errors/types/endpoints + mocks
├── components/
│   ├── ai/              # GenerationProgress（阶段进度/失败重试/停止等待）
│   ├── common/          # PageHeader、MarkdownRenderer、Empty/Error/LoadingSkeleton
│   ├── home/            # HomeLearningWorkbench、HomePulseChart、HomeMascot（Three.js）
│   ├── layout/          # AppShell、AppTopBar、BrandMark、navigation（Calm 顶部 appbar）
│   └── question/        # QuestionCard、AnalysisCard、GeneratedQuestionCard
├── composables/         # useTaskPolling（/tasks 轮询、超时与卸载清理）
├── router/              # 路由表 + 登录守卫 + 标题同步
├── stores/              # pinia 单例 + auth store
├── styles/              # tokens / arco-theme / global
├── types/               # env、RouteMeta 类型扩展
├── utils/               # markdown/KaTeX、错题标签、统计/时间、pulse 图表几何
└── views/               # 登录 + 错题录入/列表/详情 + 任务中心 + 首页/统计/设置
design-lab/              # 首页/按钮/题型/分块设计稿（静态，不参与构建）
```

除 `/login` 外，AppShell 下的页面都需要登录；未登录访问会跳转到
`/login?redirect=<原路径>`。

## 当前后端依赖

- BE-013 统计（PR #62 已合）：`GET /stats/overview` 可直接联调；mock 已对齐为 UTC+8、稀疏日期。
- BE-018 草稿（PR #64 已合）：`GET/PUT/DELETE /drafts/me` 可直接联调；本地草稿仍作兜底。
- BE-020 BYOK（#73 已合）：设置页 AI Key 可直接联调；后端 404 时面板降级为“未启用”，不阻塞其他设置。
- BE-025 三题型 PATCH（PR #55 已合）：编辑页已可用。
- BE-026 题型一致性开关（PR #58 已合，`06e29e7`）：设置页可直接联调；后端未升级时该面板降级为“后端未启用”。
- BE-027 排队取消（PR #74 待合）：任务中心/详情页的取消按钮先走 mock；#74 合并后自动走真接口。
- BE-024 两步识图 + 结果缓存（#67 / #71 已合）：前端 loading/180s 超时已接，缓存命中走 `cached`。
- BE-009/OPS-005（PR #65 / staging）：OpenAPI 快照与 staging 仍待收口。
- 时间口径：`questions` / `tasks` / `practice-records` / `auth.me` 返回 UTC naive（无 `Z`），
  `drafts` / `stats` 带 `Z`；所有展示统一走 `src/utils/time.ts` 的 `parseApiTime`，不要直接 `new Date(str)`。

## 测试

- `pnpm test` 运行 Vitest 单元测试，覆盖 API 归一化、任务错误码、草稿、图片映射（含无上限多选）、统计、设置校验、时间解析、三段取消态、首页 pulse 几何（15 files / 88 tests）。
- `pnpm test:watch` 本地监听；CI 的 frontend job 会执行 `pnpm test`。
- E2E（Playwright）暂未接入，核心路径仍以手工冒烟为主。

## 约定

- 使用 `<script setup lang="ts">`；禁止 `as any`、`@ts-ignore`、`@ts-expect-error`。
- 不引入 Tailwind 或第二套 UI 库；优先 Arco 组件。
- API 类型尽量由 `contracts/openapi/openapi.json` 生成，放 `src/api/types.ts`。
- 共享逻辑放 `src/composables/`；共享 UI 放 `src/components/common/`。
- 图片入口：电脑上传 + 手机拍照/相册（两个隐藏 input，拍照加 `capture="environment"`）。

## 相关文档

- 设计 tokens / 组件清单：`docs/product/04-design-system.md`
- 架构与 API：`docs/agent/05-architecture.md`
- 目录职责：`docs/agent/06-file-tree.md`
- 任务清单：`docs/agent/04-todos.md`
