# Piksy 部署到 DigitalOcean Droplet

这份配置适用于一台 Linux Droplet：Caddy 提供 HTTPS，应用同源提供前端、API 和 WebSocket，PostgreSQL 持久化数据，Redis 同步房间事件。启动时应用会执行现有增量迁移。

## 购买与准备

- 建议起步使用 Basic / Regular、2 vCPU、4 GiB、80 GiB SSD。2026-10-03 官方基础价格为 $24/月，域名、备份和额外服务另计；最终以购买页为准。[价格](https://www.digitalocean.com/pricing/droplets)
- 系统选 Ubuntu 24.04 LTS，使用 SSH 公钥登录。[官方初始配置](https://docs.digitalocean.com/products/droplets/getting-started/recommended-droplet-setup/)
- 地区按主要用户选择；亚洲用户可考虑 Singapore，美国或欧洲用户选择相应地区。
- 准备域名或子域名，A 记录指向 Droplet 公网 IPv4。只有使用 IPv6 时才添加对应 AAAA 记录。
- 在 DigitalOcean Cloud Firewall 放行 TCP 80、443，SSH 22 限定为管理者 IP；PostgreSQL、Redis 和应用 8000 不对公网发布。
- 按 [Docker 官方 Ubuntu 安装说明](https://docs.docker.com/engine/install/ubuntu/) 安装 Docker Engine 和 Compose plugin。

## 上传源码

将 `Dockerfile`、`backend/app/`、`backend/requirements.txt`、`scripts/export_game_modes.py`、前端源码（包括 `frontend/scripts/`）及 package-lock、`compose.production.yaml`、`deploy/Caddyfile` 和 `.env.production.example` 上传到同一个项目目录，例如 `/opt/piksy`。

不要上传本机 `.env`、数据库、备份、`.venv`、`node_modules`、邮件预览、浏览器测试文件或截图。前端在镜像内构建，不需要上传本地 `dist`。

生产配置使用新的 PostgreSQL 数据库，不会自动导入本机 SQLite。若要保留本机账号、游戏、余额和赠送会员，应先单独安排数据库迁移；不能把 SQLite 文件直接放进 PostgreSQL 卷。新数据库中用户 ID 会重新生成，管理员 allowlist 必须使用正式数据库中的账号 ID。

## 配置

在服务器项目目录执行（不覆盖已有配置）：

```bash
test -f /root/pkisy/.env.production || cp .env.production.example /root/pkisy/.env.production
chmod 600 /root/pkisy/.env.production
```

编辑 `/root/pkisy/.env.production`（生产 Compose 默认直接读取该路径，无需 export）：

- `PIKSY_DOMAIN` 填实际域名，不带协议、端口或路径。
- `PUBLIC_SITE_URL` 填确认的正式 HTTPS origin（当前为 `https://www.piksy.party`），与 `PIKSY_DOMAIN` 一致。即使不启用支付也必须填写：Docker 构建用它生成英语首页 canonical、sitemap 和 robots。修改地址后必须重新构建；详见 [首页 SEO](seo.md)。
- `POSTGRES_PASSWORD` 使用 `openssl rand -hex 32` 生成的随机值。数据库初始化后不要随意更改；数据库已有密码不会随环境变量自动变更。
- 填入服务端 AI 配置；主模型和备用模型配置与本地相同。留空时生成题目不可用，经典题库仍可使用。
- 当前邮箱登录入口默认隐藏（`AUTH_EMAIL_LOGIN_VISIBLE=false`），登录界面仅显示 Google 和匿名继续，旧注册/找回密码页面转到登录。现有账号和后端接口保留。以后重新开放时设置 `AUTH_EMAIL_LOGIN_VISIBLE=true`；若开放注册还需设置 `AUTH_EMAIL_REGISTRATION_ENABLED=true`，配置 Resend 或 SMTP、32 字符以上的随机 `EMAIL_CODE_SECRET`，将 `AUTH_EMAIL_DELIVERY` 改成 `resend` 或 `smtp`。Resend 必须使用验证过的发信域名。
- Google 登录的 Authorized redirect URI 为 `https://实际域名/api/auth/google/callback`；填入对应 Client ID 和 Secret。此处不要沿用 localhost 回调。
- `ADMIN_USER_IDS` 在正式账号创建后设置；重建应用容器生效。反馈通知使用 `FEEDBACK_TO` 和邮件配置。

生产 Compose 自动设置 HTTPS 来源、Secure Cookie 和 Google 回调，Caddy 负责证书签发与续期，代理 WebSocket。[HTTPS](https://caddyserver.com/docs/automatic-https)、[代理说明](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

Creem 支付使用 `BILLING_PROVIDER=creem`、`CREEM_ENV=production`，在同一配置文件中填写 API Key、Webhook Secret、两个 Product ID 和 PUBLIC_SITE_URL。完整步骤见 [Creem 接入](billing.md#creem-接入2026-10-18)。保留 Paddle 时设置 `BILLING_PROVIDER=paddle`。

## 启动与验收

```bash
docker compose -p piksy --env-file /root/pkisy/.env.production -f compose.production.yaml config --quiet
docker compose -p piksy --env-file /root/pkisy/.env.production -f compose.production.yaml up -d --build
docker compose -p piksy --env-file /root/pkisy/.env.production -f compose.production.yaml ps
docker compose -p piksy --env-file /root/pkisy/.env.production -f compose.production.yaml logs --tail=100 app caddy
curl --fail https://实际域名/api/health
```

不要运行会输出全部解析配置的 `config` 命令后分享输出；配置里含有密钥。使用 `config --quiet` 只验证有效性。

健康检查使用 `GET /api/health`，成功时返回 JSON `status: "ok"`；数据库或已配置的 Redis 不可用时返回 HTTP 503。`/health` 是兼容地址，也返回同样的 JSON。Docker 探活同时验证 HTTP 状态和 JSON 的 `status`，不会把首页 HTML 当作成功。`ai_configured` 只表示模型配置已填写，探活不会调用付费 AI 接口。

确认生成/创建/加入/提交/结果、两个独立浏览器的实时同步、登录和退出、恢复刷新、额度与赠送、回收站恢复和删除都在正式域名下正常。未配置支付时购买按钮应显示未开放；配置 Live 后需另外验收结账、回调到账与订阅取消。数据库和容器实机验证必须在服务器准备好之后执行；本机 Docker daemon 未启动时，Compose 语法检查不能代替容器运行验收。

## 更新与备份

以下是单容器更新方式，会短暂停止应用。需要准备新版后再切换流量、保留旧版回退时，请使用 [云服务器双版本发布指南](cloud-releases.md)。接入双版本代理后，日常应用更新应沿用该指南的脚本，避免下面的单文件 `up` 覆盖代理挂载配置。

每次更新前先备份，并将备份复制到服务器之外：

```bash
mkdir -p backups
chmod 700 backups
docker compose -p piksy --env-file /root/pkisy/.env.production -f compose.production.yaml exec -T postgres pg_dump -U game -d most_likely > "backups/piksy-$(date -u +%Y%m%dT%H%M%SZ).sql"
```

确认备份命令成功且文件非空，再上传更新的源码：

```bash
git pull --ff-only
docker compose -p piksy --env-file /root/pkisy/.env.production -f compose.production.yaml config --quiet
docker compose -p piksy --env-file /root/pkisy/.env.production -f compose.production.yaml build --pull app
docker compose -p piksy --env-file /root/pkisy/.env.production -f compose.production.yaml up -d --no-deps --no-build --force-recreate app
docker compose -p piksy --env-file /root/pkisy/.env.production -f compose.production.yaml ps app
docker compose -p piksy --env-file /root/pkisy/.env.production -f compose.production.yaml logs --tail=100 app
```

如果 `git pull --ff-only` 因服务器本地修改失败，先处理差异，不要继续构建旧代码或强制重置配置。重建 app 会短暂中断服务；浏览器刷新后才加载新版支付代码。

数据库、证书使用命名卷保存，重新构建不会重置。**不要使用 `down -v`**，它会删除这些数据卷。定期数据库备份与恢复演练仍需安排；Droplet 快照或备份可作为额外保障。
