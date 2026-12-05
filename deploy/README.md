# deploy · staging 部署（宿主机 nginx + api 容器）

## 当前状态（2026-11-14）

- 已上线：`http://47.107.30.226`（宿主机 nginx + api 容器，`/srv/bababoi/{repo,web,data}`）
- 真 Key 已切并验证：真图 5 条 / 12.9s，第二次 0.07s 命中缓存
- 演示口令只在演示手册，不在本仓库；改口令后必须 `seed_demo.py --reset --yes`
- 待办：每日备份 cron、域名 + TLS（现在纯 IP/HTTP）、#66 文档

> 拓扑：浏览器 → 宿主机 nginx（80，静态 dist + `/api` 反代）→ api 容器（127.0.0.1:8000）→ `/srv/bababoi/data`（SQLite + uploads）。
> 暂不签证书、不迁全 compose；11.28 冻结前再看。

```text
/srv/bababoi/
├── repo/     # 源码（无 .git，VERSION 文件记 commit 短 hash）
├── web/      # 前端 dist（nginx root）
├── data/     # bababoi.db(+wal/shm) + uploads/
├── backup/   # 数据库备份
└── .env      # 密钥，chmod 600；不进仓库
```

## 2026-12-04 安全加固上线注意（#156）

- **nginx.conf 需同步到宿主机**：新增了安全响应头（所有带 `add_header` 的 location 各自配置，不继承 server 级）、点文件 `404`、`server_tokens off`、管理端 `/admin/*` 与 `/health` 路由，以及 SPA 路由白名单（白名单外真实 404）。改完 `nginx -t && systemctl reload nginx`。
- **ACME 验证路径**：`/.well-known/acme-challenge/<token>` 由 `location ^~ /.well-known/` 直接读 `/srv/bababoi/web`，不会被 SPA 白名单或点文件 404 吃掉；certbot 续期前先确认该目录可写。
- **`server_name _` 只是 IP 直连阶段的占位**：绑定域名后改成实际域名（Host 白名单），并清理系统 stock server block（见下节）。
- **新增 `TASK_STALE_RUNNING_S`**（默认 180s）：必须大于 `TASK_HARD_TIMEOUT_S`（默认 120s），否则后端启动校验会直接失败。`.env.example` 已补。
- **`/api/v1/health` body 变了**：从 `{status, version, db}` 收敛为 `{status}`（仍靠 200/503 探活）；外部监控若解析旧字段需同步。`/ready` 也去掉了 version，保留 `checks`。
- **429 带 `Retry-After`**：前端/脚本可按它显示冷却；CORS 已 expose。
- HSTS 暂未启用（纯 HTTP）；HTTPS 上线后要逐个带 `add_header` 的 location 加，不能只加在 server 级。

### 清理系统 nginx 的 stock server block（一次性）

系统 `/etc/nginx/nginx.conf` 在 `include /etc/nginx/conf.d/*.conf;` 之后还有一个默认的
`server { listen 80; server_name _; root /usr/share/nginx/html; }`。它和本站重名，
`nginx -t` 会报 `conflicting server name "_"`。实际流量一直进 conf.d 的 bababoi
（include 在前，是 80 端口的默认 server），这个警告只是噪音。

建议备份后把 `/etc/nginx/nginx.conf` 里那段 stock `server { ... }` 注释掉（不要动
`include /etc/nginx/conf.d/*.conf;`），再 `nginx -t && systemctl reload nginx`。

## 阿里云（国内网络）要额外做的三件事

- **Docker 镜像加速**：控制台「容器镜像服务 → 镜像加速器」拿专属地址，写进 `/etc/docker/daemon.json` 的 `registry-mirrors` 后 `systemctl restart docker`。Dockerfile 用的是 `python:3.13-slim`（Docker Hub），没配加速器大概率拉不动。
- **pip 镜像已在镜像里固定**：`PIP_INDEX_URL` / `UV_DEFAULT_INDEX` 都指向 `mirrors.aliyun.com`；`uv` 不再自己下载 Python（`UV_PYTHON_DOWNLOADS=never`）。
- **安全组只开 80**（有域名后再加 443）。8000 只绑在宿主机 `127.0.0.1`，容器端口映射本身不对外。用 IP 访问不涉及备案；之后绑域名按阿里云要求来。
- 1C2G 的构建如果 OOM，加 1–2G swap 再 `compose build`；前端不在服务器构建，node 的消耗可以忽略。

## 首次部署

1. 宿主机准备（Docker 24+、nginx）：

   ```bash
   sudo mkdir -p /srv/bababoi/{repo,web,data,backup}
   sudo chown -R "$USER" /srv/bababoi
   sudo dnf install -y nginx sqlite   # Alibaba Cloud Linux 3；sqlite 只给宿主机备份用
   ```

2. 传源码（无 `.git`，服务器不能 git clone 时）：

   ```bash
   git archive --format=tar origin/main | gzip | \
     ssh <user>@<IP> "mkdir -p /srv/bababoi/repo && tar -xzf - -C /srv/bababoi/repo"
   ```

   把当前 commit 短 hash 写进 `repo/VERSION`，出问题先看这个文件。

3. 配置环境变量：

   ```bash
   cp /srv/bababoi/repo/deploy/.env.example /srv/bababoi/.env
   chmod 600 /srv/bababoi/.env
   # 填 JWT_SECRET（≥32 字节）、DEMO_PASSWORD、CORS_ORIGINS=["http://<IP>"]
   # 会话走 HttpOnly Cookie（#156 P2-15）：HTTPS 上线后把 SESSION_COOKIE_SECURE=true；
   # 纯 HTTP staging 保持 false，否则浏览器不会回传 Cookie、直接登不上。
   # JWT_SECRET 轮换会让所有会话失效，按“改密 + 通知”窗口执行。
   # TRUSTED_PROXIES 保持 JSON 数组，且必须含后端看到的对端网段（Docker 下是网桥网关，
   # 支持 CIDR，例如 ["127.0.0.1", "172.16.0.0/12"]）；只写 127.0.0.1 会让限流变全站一个桶
   ```

   `DATABASE_URL` / `UPLOAD_DIR` 由 compose 固定为 `/data` 下，不要在 `.env` 里改。

4. 起后端（entrypoint 会先 `alembic upgrade head` 再 uvicorn，顺序不会反）：

   ```bash
   cd /srv/bababoi/repo
   BABABOI_ENV_FILE=/srv/bababoi/.env docker compose -f deploy/docker-compose.yml up -d --build
   ```

4.1 首次部署建管理员（注册只产生 student，不会自动有 admin；ADM-002）：

   ```bash
   docker compose -f deploy/docker-compose.yml exec \
     -e ADMIN_USERNAME=admin \
     -e ADMIN_PASSWORD='<12 位以上强口令>' \
     -e ADMIN_EMAIL=admin@example.com \
     api python scripts/seed_admin.py
   # 已有账号默认不动；改线上口令必须在服务器 shell 追加 --reset --yes
   ```

5. 探活：

   ```bash
   curl -s http://127.0.0.1:8000/api/v1/health
   curl -s http://127.0.0.1:8000/api/v1/ready
   # ready 里 checks.llm：mock 阶段是 "mock"，切真 Key 后必须是 "configured"
   ```

6. 前端 build（开发机；`package.json` 没有 packageManager 字段，必须锁 pnpm 9）：

   ```bash
   docker run --rm -v "$PWD/frontend:/app" -w /app node:22-alpine \
     sh -c "npm i -g pnpm@9 && pnpm install --frozen-lockfile && \
            VITE_API_BASE_URL=/api/v1 VITE_USE_MOCK=false pnpm build"
   rsync -a frontend/dist/ <user>@<IP>:/srv/bababoi/web/
   ```

7. nginx（**先清默认站点**：它的 `default_server` 会抢走 IP 访问，页面显示欢迎页而不是前端）：

   ```bash
   sudo rm -f /etc/nginx/sites-enabled/default /etc/nginx/conf.d/default.conf
   sudo cp /srv/bababoi/repo/deploy/nginx.conf /etc/nginx/conf.d/bababoi.conf
   sudo nginx -t && sudo systemctl enable --now nginx && sudo systemctl reload nginx
   ```

8. 灌种子（首次；`APP_ENV=staging` 才允许）：

   ```bash
   docker compose -f deploy/docker-compose.yml exec api python scripts/seed_demo.py
   # 改口令/答案要重建演示数据：加 --reset --yes
   ```

9. 切真模型（验收前）：`.env` 里 `LLM_MOCK=false` + 填 `LLM_API_KEY`，然后
   `docker compose up -d` 重起，再确认 `/ready` 的 `checks.llm == "configured"`。

10. 启用 BYOK（可选，P1）：`.env` 填 44 字符的 `SETTINGS_ENCRYPTION_KEY`（生成命令见
    `deploy/.env.example`），`up -d` 重起后验证：

    ```bash
    curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer <token>" \
      http://127.0.0.1/api/v1/settings/ai   # 期望 200，body 里 configured=false
    ```

    这个 key 与数据同寿命，**更换前先清空 `user_ai_settings`**，否则已存密文全部解不开。

## 日常更新

```bash
# 开发机
git archive --format=tar origin/main | gzip | \
  ssh <user>@<IP> "mv /srv/bababoi/repo /srv/bababoi/repo.bak-$(date +%m%d) && \
                   mkdir /srv/bababoi/repo && tar -xzf - -C /srv/bababoi/repo"
# 服务器
cd /srv/bababoi/repo
BABABOI_ENV_FILE=/srv/bababoi/.env docker compose -f deploy/docker-compose.yml up -d --build
```

entrypoint 自动迁移；升级前先按下面备份库。

## 回滚

```bash
cd /srv/bababoi
mv repo repo.bad && mv repo.bak-<MMDD> repo
cd repo && BABABOI_ENV_FILE=/srv/bababoi/.env docker compose -f deploy/docker-compose.yml up -d --build
# 若新版本写过新迁移：换回旧库备份（见下），DB 结构不能只回退代码
```

## 备份（WAL 模式，只拷 .db 会丢最近事务）

```bash
# 宿主机上直接跑（sqlite3 CLI 不再进镜像）
sqlite3 /srv/bababoi/data/bababoi.db ".backup '/srv/bababoi/backup/bababoi-$(date +%Y%m%d-%H%M).db'"
ls -lh /srv/bababoi/backup/
```

上传目录在 `/srv/bababoi/data/uploads`，与库一起备份整个 `data/` 即可。

## 验收

- `http://<IP>/api/v1/health`、`http://<IP>/api/v1/ready` 200；`ready.checks.db == "ok"`
- 首页能开，`/questions/3` 刷新不 404
- student01 登录；刷新仍在线
- 传一张手机实拍多题图 → ≥4 条；同一张再传一次走缓存（`vision_extract_cache.hit_count` 有值）
- 设置页不 404、统计有数字（说明连真后端）
- 重启容器后登录态与图片都在（验卷）

## 已知取舍

- **只能单进程**：worker 随进程起，多副本会重复消费队列；SQLite 也单写。entrypoint 已固定 `--workers 1`。
- **不加 `--proxy-headers`**：XFF 由 `app/utils/client_ip.py` 解析；`TRUSTED_PROXIES` 支持单个 IP 与 CIDR 网段（Docker 下填网桥网段，不要只填 `127.0.0.1`）。
- **413 不走错误信封**：上传超限由 nginx 直接返回，前端只能给通用文案。
- **SSE 暂无**：`proxy_buffering off` 是给 BE-010 留的口子，当前没有流式接口。
- **VITE_USE_MOCK 生产无效**：`main.ts` 有 `import.meta.env.DEV` 守卫；部署脚本仍显式写 `false`，防有人用 `vite preview` 当部署。
- **mock 期缓存不与真 Key 互通**：缓存键含 model（mock 记 `"mock"`），切真 Key 后第一次识图必慢、第二次才命中。
- **容器以 root 运行**：`/srv/bababoi/data` 里的文件属主是 root，宿主机备份要 sudo；将来改非 root 用户必须先 `chown -R` 数据目录。
- 11.14 前必须有可访问地址；11.28 冻结部署。

## SPA 路由白名单（issue #156 P1-11）

白名单已落在 `deploy/nginx.conf`：只对下面这些真实路由回 `index.html`，其余路径（如 `/debug`、`/admin/debug`、`/backup.zip`）返回真实 404。静态资源 `assets/`、`admin/assets/`、`favicon.svg` 单独放行。

学生端（`frontend/src/router/index.ts`，部署在 `/`）：

- `/login`、`/forgot-password`
- `/`、`/questions`、`/questions/new`、`/questions/print`、`/questions/:id`、`/questions/:id/edit`
- `/tasks`、`/practice`、`/practice/:id`、`/stats`、`/settings`
- 兜底 `/:pathMatch(.*)*` 是应用内 404 页；nginx 白名单会先返回真实 404，应用内 404 页不会渲染

管理端（`admin/src/router/index.ts`，base `/admin/`）：

- `/admin/login`
- `/admin/`、`/admin/users`、`/admin/password-requests`、`/admin/questions`、`/admin/tasks`、`/admin/ai-logs`、`/admin/audit`、`/admin/alerts`、`/admin/system`
- 兜底 `/admin/:pathMatch(.*)*` 重定向到 `/admin/`；nginx 白名单会先返回真实 404，该重定向不会执行

白名单骨架（完整版含安全头/缓存/反向代理，见 `deploy/nginx.conf`）：

```nginx
location ~ /\.(?!well-known) { return 404; }
location ^~ /.well-known/ { root /srv/bababoi/web; try_files $uri =404; }
location = /            { try_files /index.html =404; add_header Cache-Control "no-cache"; }
location = /favicon.svg { try_files /favicon.svg =404; }
location /assets/       { add_header Cache-Control "no-cache"; }

location ~ ^/(login|forgot-password|questions|tasks|practice|stats|settings)(/.*)?$ {
    try_files $uri /index.html;
}

location = /admin     { return 301 /admin/; }
location = /admin/    { try_files /admin/index.html =404; add_header Cache-Control "no-cache"; }
location /admin/assets/ { add_header Cache-Control "no-cache"; }
location ~ ^/admin/(login|users|password-requests|questions|tasks|ai-logs|audit|alerts|system)(/.*)?$ {
    try_files $uri /admin/index.html;
}

location / { return 404; }
```

> 注意：管理端不能再用 `location /admin/` 做兜底，否则 `/admin/debug` 也会回
> index.html；必须按上面的已知路由前缀白名单。学生端同理。
