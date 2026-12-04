# ADR-014 会话改为 HttpOnly Cookie + CSRF 双提交

- 状态：Accepted
- 日期：2026-12-04
- 决策人：霹雳马桶（产品/前端）+ agent；响应 #156 P2-15 的方案 B

## 背景

学生端与管理端的 JWT 原先放在 `localStorage`，全站无 Cookie。任何一处 XSS 都可以直接读走 7 天有效的 token，在另一台机器上复用；改密之外没有吊销手段。红队报告把它列为 P2-15，并给出两个方案：A 维持 Bearer + 严格 CSP（成本低），B 改 HttpOnly Cookie + CSRF（前端大改）。

## 决策

采用 B：

1. JWT 只写入 `bababoi_session`，`HttpOnly`、`SameSite=Lax`、`Path=/`；HTTPS 部署时 `SESSION_COOKIE_SECURE=true`。
2. 登录/注册响应不再回传 `access_token`；前端不再读写 localStorage 中的任何 token。
3. CSRF 用双提交 Cookie：非 HttpOnly 的 `bababoi_csrf` 由任一响应自动种下，前端放进 `X-CSRF-Token`；Cookie 认证的非安全方法缺头/不一致返回 403 `AUTH_CSRF_INVALID`。
4. 所有非安全方法的 `Origin` 必须命中 `CORS_ORIGINS` 或与请求 Host 同源；登录 CSRF 一并拦截。
5. Bearer 保留给测试与命令行客户端；`get_current_user` 优先读 Bearer，Bearer 请求不需要 CSRF。
6. TTL 按角色派生：学生 7 天；`role=admin` 无论走哪个登录入口都是 8 小时（P1-7）。

## 后果

- 得到：XSS 无法直接读走长期 token；会话作用域由浏览器 Cookie 约束；CSRF 有明确的双提交与 Origin 两道闸。
- 放弃：纯前端无法再“只清本地 token”完成登出，必须调用 `/auth/logout` 清 Cookie；学生端与管理端在同一浏览器共享一个会话。
- 风险：staging 若仍是 HTTP，`SESSION_COOKIE_SECURE=true` 会让浏览器丢弃 Cookie，必须按部署说明开关；跨源直连（不用 Vite 代理）需要 `credentials: 'include'` 且 SameSite 限制更严格，默认开发/部署都走同源代理。
- 测试：后端用例统一用 Cookie 里的 token 转 Bearer，Cookie/CSRF 路径由 `test_session_cookie.py` 单独覆盖。

## 备选

- A：保留 localStorage + 严格 CSP。成本低，但 CSP 一旦有缺口仍然可被 XSS 窃取长期 token，未选。
- Refresh token + 短 access token：更复杂，当前单实例、无第三方客户端，收益不足。

## 链接

- Issue #156（P2-15）
- `backend/app/core/session.py`、`frontend/src/api/csrf.ts`、`admin/src/api/csrf.ts`
- `docs/agent/05-architecture.md` §6.3
