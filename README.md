# 好朋友，来一局 · 第四阶段 MVP

加载优化：`/price` 与首页一样在构建时预渲染，基础价格无需 JavaScript 即可阅读。博客直接打开时复用服务端注入的数据，同一标签页内缓存公开文章 30 秒，过期后在保留正文的同时刷新；管理员发布或删除会清空该标签页的缓存。后台、历史和 FAQ 按路由加载。FastAPI 对大响应启用 gzip，并给带内容哈希的 `/assets/` 设置一年 immutable 缓存，账号等 API 仍为 no-store。Creem 商品价格并行校验后缓存 5 分钟，结账仍实时校验商品。部署这些修改需重新构建前端并更新后端；网络或隧道故障需另外对照回源地址和公网地址测速。

输入你们是谁、想获得什么结果 → 自动选择玩法并生成私有草稿 → 确认概要 → 创建房间 → 邀请朋友 → 实时答题 → 后端确定性结算 → AI 娱乐解说 → 公开分享。

网站根路径 `/` 是多模式社交游戏首页（Good Company）：首屏提供「开始玩」按钮，点击后进入 `/app` 统一输入页，不要求选择模式。用户描述伙伴、场景和主题 → 原有系统自动匹配玩法并生成私有草稿 → 确认概要 → 创建房间。`GET /api/game-modes` 从后端注册表返回 `most_likely`、`knows_me`、`role_test` 的名称和说明，首页卡片只介绍能力，没有选择按钮或创建路由。没有手动选择模式或 `GenerationRequest.game_mode` 锁定参数。首页包含通用流程、使用场景、更多玩法占位及进入统一输入页的 CTA，不宣传生成技术。`/app` 旧入口、`/create` 内置题库和已有房间/结果流程保留；已撤掉本次新增的 `/games` 模式选择页。匿名试玩与登录后的数据归属继续工作。

React + TypeScript + Vite；Python + FastAPI + SQLAlchemy。支持 PostgreSQL 和 Redis，本地也可使用 SQLite 单进程。三个模式共用房间、实时同步、草稿、持久化分析和分享：

- **谁最可能 most_likely**：匿名投票，默认 8 题，支持 6～20 题；经典题库和新 AI 游戏最多 20 人。结果保留昵称与票数，不公开谁投给了谁，房主也没有明细权限。
- **谁更了解谁 knows_me**：恰好两人，默认 8 题，支持 8～20 题，先回答自己，再猜对方；全部完成后按房间昵称向双方揭晓真实答案、猜测和正确情况。公开分享和账号历史只展示聚合结果。
- **主题角色测试 role_test**：私密作答，最多 20 人，默认 8 题，支持 8～20 题；按隐藏动态维度评分，展示昵称、角色与团队组合，不公开个人逐题选择。

人数、题数上限统一在 `backend/app/game_limits.py`。已保存游戏若显式配置了更小人数上限，仍保留原配置；新生成多人游戏默认上限 20 人，AI 解说可覆盖全部 20 位玩家。

AI 设计内容并解说后端已经计算的事实，人数、阶段、答案和统计由后端控制。保留内置投票题库入口，无需 AI 也可玩。第四阶段源码结构、数据模型和 API 见 [docs/stage4.md](docs/stage4.md)。

页面右上角的设置按钮内可以切换 English、中文、日本語、한국어；首次访问默认英语，最后一次手动选择会保存在当前浏览器，跳转页面、刷新和打开房间或结果链接都不会覆盖。尚未设置界面语言的浏览器会自动跟随草稿或房间语言。创建经典游戏或 AI 游戏时，所选语言写入游戏和房间；题目和 AI 解说按游戏语言生成。已有游戏默认中文，切换界面语言不会重新翻译已保存的题目。

## 仓库文件与本地产物

公开政策页：`/terms`（服务条款）、`/privacy`（隐私政策）、`/refund`（退款政策），无需登录，可从全站页脚访问，支持四种界面语言及浅色/深色主题。正文与公开主体资料集中在 `frontend/src/legalContent.ts`；修改后需重新构建前端。运营者确认的公开名称为 `Piksy`，所在地为中国北京。对外邮箱统一为 `support@piksy.party`，由 `frontend/src/support.ts` 管理，三个政策页联系区、首页页脚和反馈弹窗共用该配置。所在地会随界面语言显示对应译文。

这些页面说明现有服务规则，不增加自动退款接口或账号删除接口。退款通过联系邮箱或 Paddle 支持人工申请，涉及额度/权益的调整应与已批准的退款核对处理。隐私页记录了本版本实际主备模型接口；切换服务商、数据用途、部署地区或保留措施时，需同步核实并更新对应说明。支付条款与退款说明核对自 Paddle 当前的 [Buyer Terms](https://www.paddle.com/legal/buyer-terms)、[Refund Policy](https://www.paddle.com/legal/refund-policy)，保留适用的消费者强制性权利。

提交源码、测试、依赖清单（包括 `frontend/package-lock.json`）、配置模板、部署文件和文档。网站使用的静态资源保留在 `frontend/src/` 和 `frontend/public/`；`logo/` 保存原始设计素材。

`.gitignore` 排除真实环境配置、签名密钥、数据库及备份、邮件预览、依赖目录、缓存、构建结果、日志和 `artifacts/`。这些文件仍保留在本地；业务数据和密钥需单独备份。新克隆的项目需要安装依赖，并从 `.env.example` 或 `.env.production.example` 创建本机或服务器配置。模板中只保留空值或示例值。

可复用的辅助脚本放在 `scripts/`，输出仍写入被忽略的 `artifacts/`：

- `verify_ai_backup.py`：使用 `--run` 显式开启真实备用模型验证，会产生 API 用量。
- `generation_benchmark.py`：运行真实生成基准测试，会产生 API 用量；用于开发实验，不是常规离线测试。
- `privacy_browser_server.py`：使用测试桩和独立数据库的浏览器测试服务，可从项目根目录执行 `.venv/Scripts/python.exe -m uvicorn scripts.privacy_browser_server:app --host 127.0.0.1 --port 8001`。

首次提交前用 `git status --short` 和 `git diff --cached --stat` 检查待提交文件。`.gitignore` 不会移除已经被 Git 跟踪的文件，也不负责过滤网页手动上传的文件。

## 本地启动（Windows，无需 Docker）

需要 Node.js 22+ 和 Python 3.12+，推荐使用 uv。在项目根目录执行：

```powershell
uv venv .venv --python 3.12
uv pip install --python .venv/Scripts/python.exe -r backend/requirements.txt
```

首次配置时复制 `.env.example` 为 `.env`（已有配置请直接编辑，避免覆盖），填写：

```dotenv
AI_BASE_URL=https://api.deepseek.com
AI_MODEL=deepseek-flash
AI_API_STYLE=responses
AI_API_KEY=你的密钥
```

然后启动：

```powershell
./start.ps1
```

打开 http://localhost:8000 。脚本构建前端后启动 FastAPI。后端自动读取根目录 `.env`，现有进程环境变量优先；修改配置后需要重启后端。密钥只在服务端使用，不进入浏览器、API 响应或业务日志。未配置 AI 时，首页仍可进入经典题库。

可选自动备用模型：填写 `.env` 的 `AI_BACKUP_BASE_URL`、`AI_BACKUP_MODEL`、`AI_BACKUP_API_KEY`，并按接口设置 `AI_BACKUP_API_STYLE`（`responses` 或 `chat_completions`，必须支持原生 JSON Schema）。三项必填配置留空或缺失时，备用不会启用，主接口行为不变。生成题目、玩法识别和结果解说共用自动切换；主接口超时、断连、限流、认证失败、HTTP 402 余额不足、模型地址失效或服务端错误时，同一调用最多再尝试一次备用。内容拒绝、普通请求参数错误和结果校验失败不会触发切换；所有备用输出仍经过相同内容、结构和隐私校验。最终记录实际成功的模型。

启用备用时主接口默认最多等待 25 秒（`AI_FAILOVER_TIMEOUT_SECONDS`），备用最多 30 秒（`AI_BACKUP_TIMEOUT_SECONDS`），仍受生成/解说的总体超时限制。主接口故障后当前服务进程默认 60 秒优先使用备用（`AI_FAILOVER_COOLDOWN_SECONDS`），之后恢复尝试主接口；重启会重置此临时状态。两个接口均失败时仍使用原有错误处理，普通游戏统计和结果保留。切换不另建草稿、房间或扣游戏额度，但上游超时的请求可能仍被模型供应商计费。

千问 `qwen3.8-flash` 使用 `AI_BACKUP_API_STYLE=chat_completions`；本项目实测该接口的 Responses 请求未遵守 `text.format` Schema，而 Chat Completions 的原生 `response_format` Schema 生效。因此该模型配置为 Responses 时，调用层也会转换为 Chat Completions，并保留其支持的原生数量、长度、数值上下限。调用层设置 `enable_thinking=false`，减少额外推理等待。可用 `.venv/Scripts/python.exe scripts/verify_ai_backup.py --run` 对三种模式执行真实备用生成、确定性聚合和解说校验；主接口故障仅在测试进程模拟，使用合成玩家，不写应用数据库或消耗游戏局数，仍会产生供应商 API 用量。

默认数据保存到 `backend/game.db`，SQLite 只运行一个服务进程。升级启动会自动执行幂等增量迁移，保留第一阶段的游戏、房间、答案和结果；升级前请备份数据库。当前工作区升级前的备份位于 `backend/backups/`。

不用 uv 时可用 `python -m venv .venv`，再执行 `.venv/Scripts/python.exe -m pip install -r backend/requirements.txt`。

同一浏览器的普通标签共享玩家身份。模拟第二个人可使用该浏览器的隐身窗口、另一浏览器或独立浏览器配置；属于同一隐身会话的多个窗口也可能共享身份。房主复制房间链接，其他玩家输入不同昵称加入；至少两人时房主可开始。

手机使用电脑的局域网 IPv4 地址，例如 `http://192.168.1.20:8000`。电脑和手机需在同一局域网且 8000 端口可访问；创建、加入和分享尽量统一使用这个地址。脚本监听 `0.0.0.0`。

通过局域网、Cloudflare 隧道或正式域名访问时，在根目录 `.env` 的 `ALLOWED_ORIGINS` 中加入实际网站来源，否则创建房间、提交昵称和其他写入请求会返回「请求来源不允许」。这项配置独立于 Google 登录回调，匿名用户也使用同一来源校验。多个来源用逗号分隔，只填写协议、域名和端口，不填写 `/room/...` 等路径，不支持通配符。例如：

```dotenv
ALLOWED_ORIGINS=http://localhost:8000,http://127.0.0.1:8000,http://192.168.1.20:8000,https://game.example.com
```

未配置时默认允许 `http://localhost:8000` 和 `http://127.0.0.1:8000`，本机回环地址的同源请求继续可用。修改后重启后端；Docker Compose 需要重建应用容器以加载新环境变量。Cloudflare 临时域名变化时更新对应来源。前后端应通过同一个网站地址提供服务，浏览器标记为 `cross-site` 的请求仍会被拒绝。

## PostgreSQL + Redis

正式部署到 DigitalOcean 请使用独立的 [生产部署指南](docs/deploy-digitalocean.md) 和 `compose.production.yaml`，其中包含 HTTPS、持久化数据、自动重启和生产配置模板。下面的 `compose.yaml` 保留用于本地容器开发。

需要在云服务器更新应用并减少用户中断时，使用 [双版本发布指南](docs/cloud-releases.md)：先准备候选镜像和数据库备份，再通过 Caddy 切换流量，保留旧容器用于回退。该流程适用于兼容的版本更新，不替代数据库迁移审核或后台任务排空。

启动 Docker 引擎并配置 `.env` 后执行：

```powershell
docker compose up --build -d
```

Compose 包含健康检查、持久化卷和 AI 配置传递。完整 PostgreSQL DDL 见 `docs/schema.sql`，增量 SQL 见 `backend/migrations/002_ai_game_designer.sql`、`003_private_game_drafts.sql`、`004_result_analyst.sql`、`005_multi_game_modes.sql` 和 `006_game_language.sql`。也可配置已有服务的 `DATABASE_URL`、`REDIS_URL` 后执行 `start.ps1`。

多实例需连接同一 PostgreSQL 和 Redis。完整题目草稿保存在数据库的 `game_drafts` 表，有效期两小时，服务重启后仍可凭草稿 ID 和随机凭证确认。生成新草稿时清理过期草稿；浏览器只保存概要、标识和凭证，不保存题目。

当前实际验收环境为 SQLite 单进程；本机没有运行 Docker 引擎，PostgreSQL / Redis 部署尚未实机验收。

## WSL 测试域名（Cloudflare Tunnel）

使用独立配置 `compose.tunnel.yaml`，沿用项目根目录 `.env`。在 `.env` 中增加 `PIKSY_DOMAIN=www.piksy.party`（不带协议或末尾的点）和 `PUBLIC_SITE_URL=https://www.piksy.party`，保留现有数据库密码、AI 配置和 `PADDLE_ENV=sandbox`。该域名现已确认为正式规范地址；`PUBLIC_SITE_URL` 也在构建时生成 SEO 文件，不再根据隧道 Host 推断。这份配置自动设置 HTTPS 来源、安全 Cookie 和 Google 回调地址，并保留 Paddle 沙箱测试能力。若使用 Google 登录，需在 Google 控制台允许 `https://www.piksy.party/api/auth/google/callback`。

在 WSL 项目目录运行：

```bash
docker compose -f compose.tunnel.yaml config --quiet
docker compose -f compose.tunnel.yaml up -d --build
curl --fail http://127.0.0.1:8000/api/health
```

在 Cloudflare 控制台的 Networking → Tunnels 创建 Tunnel，按页面提供的 Linux 安装与运行指令，将 `cloudflared` 直接安装在运行应用的同一 WSL 发行版中。添加 Published application 路由：子域名 `www`，域名 `piksy.party`，Service URL 为 `http://127.0.0.1:8000`。使用界面提供的实际连接令牌，不要将其写进仓库。域名路由配置参考 [Cloudflare 官方流程](https://developers.cloudflare.com/tunnel/get-started/)。若已有 `www` DNS 记录，先确认其用途再处理冲突。

浏览器通过 `https://www.piksy.party` 访问；本地 HTTP 仅作为 Tunnel 回源和健康检查入口。此配置将 8000 端口仅绑定到宿主机回环地址，并信任代理转发的协议信息，使登录正确识别 HTTPS；不要改成公开监听，也不要将 `cloudflared` 放入普通桥接容器后仍使用 `127.0.0.1` 回源。WSL 和 Tunnel 必须保持运行，电脑休眠会中断访问。

在同一目录、同一 Compose 项目名下，从默认 `compose.yaml` 切换时会复用原来的服务和命名数据卷。若之前使用了生产配置的 `piksy` 项目或自定义 `-p`，需先确认项目名和数据卷。不要执行 `down -v`。以后更新代码继续使用 `-f compose.tunnel.yaml`；仅修改应用环境配置时执行 `docker compose -f compose.tunnel.yaml up -d --force-recreate app`。

## 前端开发

首页已接入构建时英语预渲染，FastAPI 为 `/` 返回独立 `home.html`，其他路由继续使用 SPA。正式地址通过 `PUBLIC_SITE_URL` 显式配置；sitemap 第一阶段只列首页，robots 允许公开内容和静态资源。正式构建、Docker/双版本发布及验收见 [首页 SEO](docs/seo.md)。本地 `start.ps1` 使用不含正式 canonical 的 `build:local`，不能将该产物用于正式发布。

后端启动后，在另一终端执行：

```powershell
cd frontend
npm install
npm run dev
```

Vite 将 `/api` 和 `/ws` 代理到 8000。生产构建由 FastAPI 同源托管，预览、房间和公开结果链接均可直接刷新。

## 验证

后端测试使用临时数据库，不修改本地游戏数据：

```powershell
./.venv/Scripts/python.exe -m pytest -q
```

覆盖原多人流程、权限、并发写入、统计和恢复，以及 Schema 校验、单次修复、超时、后端草稿凭证、幂等确认、独立保存游戏和旧数据库迁移。

启动服务后运行浏览器测试：

```powershell
cd frontend
npx playwright install chromium
npm run test:e2e
```

使用系统 Edge 可以不下载 Chromium：

```powershell
$env:PLAYWRIGHT_CHANNEL='msedge'
npm run test:e2e
```

默认包含真实经典游戏流程及使用测试桩的 AI 页面故障和恢复检查。测试当前服务时，如果已配置 AI，完成经典游戏也会触发一次真实 Result Analyst。真实模型验收需明确开启，会向已配置接口发送请求并产生用量：

```powershell
$env:RUN_LIVE_AI_TESTS='1'
npm run test:e2e
```

真实 AI 用例检查两次 Designer（生成与重新生成）、一次整局 Analyst，以及四人投票、概要刷新、结算、角色、文案复制、PNG 下载、匿名分享和同款创建。包含两个手机视口；截图写入 `artifacts/`。浏览器测试会在当前服务留下测试房间，`TEST_BASE_URL` 可指定测试服务。

第四阶段的三个模式完整验收可单独运行（每个模式一次生成、一次分析）：

```powershell
$env:RUN_LIVE_AI_TESTS='1'
npx playwright test tests/multi-modes.spec.ts
```

覆盖自动选模式、只含概要的确认页、独立玩家加入、双人两阶段及保密、角色隐藏评分、自动结算、真实 AI 解说、手机布局、公开分享和同款复用。

## 意见反馈

右上角设置内的「意见反馈」支持匿名提交。必填反馈内容（最多 3000 字），联系邮箱选填；只附带当前页面路径，不发送 URL 查询参数、会话凭证或原始游戏答案。`POST /api/feedback` 验证内容、来源、访客身份和限流，先保存到 `feedback` 表，再异步通知。相同提交 ID 在同一访客身份下可安全重试，不重复保存。

在根目录 `.env` 填写：

```dotenv
RESEND_API_KEY=
RESEND_FROM=
FEEDBACK_TO=
```

`RESEND_API_KEY` 填 Resend Sending access 密钥；`RESEND_FROM` 填已验证域名下的发件地址，例如 `Piksy <feedback@你的域名>`；`FEEDBACK_TO` 填你接收意见的邮箱。配置完成后重启后端。反馈通知独立于邮箱登录，`AUTH_EMAIL_DELIVERY` 可以继续为 `disabled`。

未配置邮件时仍保存反馈，配置后启动会发送积压通知。通知失败最多自动尝试 5 次，重启可恢复待发送记录；最终失败仍保留内容，可在数据库查看 `email_status`。`SENT` 表示 Resend 已接受通知，实际收件情况在 Resend 控制台查看。用户填写联系邮箱时，邮件带 `reply_to`，可以直接回复。没有公开反馈列表或管理页面。

## 轻量账号：邮箱密码、Google 登录与历史记录

登录以弹窗形式显示在原页面上，默认显示邮箱密码登录、邮箱注册、找回密码、Google 和匿名继续；`/register` 和 `/reset-password` 可直接访问并保留返回地址。`AUTH_EMAIL_LOGIN_VISIBLE=false` 可隐藏邮箱界面，`AUTH_EMAIL_REGISTRATION_ENABLED=false` 可单独关闭新用户注册，两项默认均为 `true`。隐藏入口不删除现有账号或关闭后端接口。邮箱注册通过验证码和密码创建账号，找回密码通过验证码重置；旧验证码账号和 Google 账号设置密码时仍使用原来的 User，不丢失游戏和结果。弹窗切换、刷新和登录成功均保留 `return_to`。

**Resend 发信**：在项目 `.env` 填入 `RESEND_API_KEY` 和 `RESEND_FROM`，将 `AUTH_EMAIL_DELIVERY` 改成 `resend` 后重启后端。示例：

```dotenv
AUTH_EMAIL_DELIVERY=resend
RESEND_API_KEY=你的Resend密钥
RESEND_FROM=好朋友，来一局 <noreply@你的已验证域名>
```

`EMAIL_CODE_SECRET` 已在本机配置，保持现有值即可；使用 Resend HTTP API 不需要填 SMTP 配置。API Key 在 [Resend API Keys](https://resend.com/api-keys) 创建，可选择 Sending access 和对应发信域名。按 [域名验证说明](https://resend.com/docs/dashboard/domains/introduction) 在 Resend 添加你拥有的域名并配置其显示的 DNS 记录，验证后用该域名的发件地址。尚无已验证域名时可临时使用 `onboarding@resend.dev`，但只能发送到你注册 Resend 的本人邮箱，不能供朋友注册使用（[官方测试限制](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain)）。

验证码由后端通过 `https://api.resend.com/emails` 发送，每个验证码请求使用固定的 Idempotency-Key；API Key 只留在服务端。只有 Resend 返回成功和邮件 ID 才向前端返回发送成功，接口失败、限流或超时会使该验证码失效，不会退回本机预览冒充真实发送成功。API 接受邮件不等于最终送达，可在 Resend 控制台查看实际投递状态。邮箱密码登录不依赖发信服务，验证码仅用于注册或设置密码。

邮箱密码通过 `POST /api/auth/login` 验证。密码长度为 8–128 个字符，服务端只保存随机盐的 scrypt 哈希，不返回密码或哈希；校验错误响应也不会回显密码。登录按邮箱每 10 分钟最多 10 次、来源每 10 分钟最多 30 次限流，未知邮箱与错误密码返回相同提示。密码登录只在本机或 HTTPS + Secure Cookie 下开放。重置密码会撤销全部旧 Session 和未消费验证码，不自动登录；完成后返回登录页。

发送注册验证码前会检查已有邮箱身份和 Google 账号；重复注册直接返回 409，提示登录或设置密码，不发送邮件、不创建验证码。提交验证码时再次检查，避免另一端先完成注册后覆盖账号密码。

注册表单保留邮箱、密码和确认密码，主按钮为 Create account。首次提交 `request-code` 的注册请求必须包含至少 8 个字符的 `password`；后端校验邮箱格式、密码长度和重复邮箱后才发验证码。前端另行检查两次密码一致，最终验证邮箱后才建立账号。密码仅在验证成功时保存为哈希，不写入验证码记录。

注册和设置密码使用一次性邮箱验证码：`request-code` 的 `intent` 为 `register` 或 `reset_password`，`verify-code` 在注册时同时提交验证码和密码。忘记密码先只提交邮箱，所有邮箱得到相同提示；验证码通过后签发仅可重置密码的 5 分钟凭证，再由 `POST /api/auth/reset-password` 提交新密码和确认密码。凭证只在当前弹窗内存中保存，服务端保存其 SHA-256 摘要，绑定 Guest Cookie、验证码用途和原账号，单次使用。成功后旧密码、全部账号 Session 和其他验证码或重置凭证失效；不会创建新 User 或自动登录。Google 用户验证邮箱后可为原账号设置密码。注册不能覆盖已有账号密码。验证码 10 分钟有效、最多尝试 5 次、一次消费，摘要使用服务端随机密钥 HMAC。请求与当前 HttpOnly Guest Cookie 绑定，登录后复用账号 Session 和匿名记录领取，返回原页面。旧接口的 `continue` 验证码流程保留兼容。Google 已验证的相同邮箱与邮箱账号可复用账号；未验证的邮箱不会触发关联；邮箱账号后续使用 Google 登录时，只有 Gmail 或 Google Workspace 才可直接关联，其他第三方邮箱仍须验证码证明当前所有权（依据 Google 官方 ID Token 验证规则：https://developers.google.com/identity/gsi/web/guides/verify-google-id-token）。相同邮箱对应多个 Google 身份时必须使用 Google 登录。

SMTP 是网站发送验证码邮件的服务。`.env` 中设置 `AUTH_EMAIL_DELIVERY=smtp`，填写 `SMTP_HOST`、`SMTP_PORT`、`SMTP_USERNAME`、`SMTP_PASSWORD`、`SMTP_FROM` 和 `SMTP_TLS`（587 通常使用 starttls，465 使用 ssl，以服务商配置为准）。`EMAIL_CODE_SECRET` 必须为至少 32 字符的服务端随机密钥。修改后重启。真实发信配置未接入前，本机可以使用 `AUTH_EMAIL_DELIVERY=preview`：邮件保存到 `backend/mail-preview/<challenge_id>.eml`，可用文本编辑器打开读取验证码，不会发到邮箱；前端不会收到验证码。预览模式仅允许本机 loopback 访问，不适用于局域网或生产环境。预览目录不由网站公开提供，也不纳入版本控制。上线使用 SMTP、HTTPS 和 Secure Cookie。

邮箱提供 `POST /api/auth/login`、`POST /api/auth/request-code`、`POST /api/auth/verify-code` 与 `POST /api/auth/reset-password`。`GET /api/auth/me` 提供 `password_enabled`、邮箱验证码入口是否可用和投递模式，不返回密钥或验证码。发送间隔至少 60 秒，每个邮箱每小时最多 5 次、每个来源每小时最多 15 次；发送失败会使对应验证码失效。迁移 `014_email_passwords` 与 `015_password_reset_codes` 为 `email_identities` 增加可空 `password_hash`，为 `email_challenges` 增加用途、可空账号关联和重置凭证摘要及期限字段，保留旧 Google 账号、Session、Guest 和游戏归属。

匿名用户仍可创建、加入、答题、看结果和公开分享。首页账号入口、`/login`、`/me` 和结果页保存入口只增加长期归属。Participant 继续作为游戏身份，GameModeHandler 与 WebSocket 的游戏协议不变。

在 Google Cloud 的 Google Auth Platform 中建立 Web 应用客户端，授权重定向 URI 填 `http://localhost:8000/api/auth/google/callback`；配置 `.env` 中的 `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、`GOOGLE_REDIRECT_URI` 后重启服务。测试阶段按 Google 控制台的受众设置添加测试账号。本机统一使用 localhost，127.0.0.1 是另一个浏览器身份。上线时换成正式 HTTPS 回调，并将 `AUTH_COOKIE_SECURE=true`；服务不会在不安全的生产回调配置下开启登录。没有配置 Google 时，匿名游戏仍可运行，登录页明确显示尚未配置。

服务端采用授权码 + PKCE，通过 Google 公钥验证 ID Token 的签名、issuer、audience、有效期与 nonce；state 另与一次性浏览器 Cookie 绑定。Google 账号标识使用 sub，不按相同邮箱合并用户，不保存 Google Access/Refresh Token。正式 Session 有效期 30 天，Cookie 为 HttpOnly/SameSite=Lax，数据库仅存令牌哈希；登出撤销 Session，并替换当前 Guest Cookie。写接口检查 Origin/Sec-Fetch-Site，登录发起及回调使用数据库限流。

稳定 Guest Identity 存在 HttpOnly Cookie 中，Participant 与 Game/Room 记录可空的 Guest/User 外键。登录回调在事务与行锁内执行 `claim_guest_identity`，将 Guest 下的参与记录和创建内容归属账号，Result/Answer 通过原来的 room_id/participant_id 自动保留关联；不会复制、重新统计或重新调用 AI。领取幂等，其他账号领取同一 Guest 会失败。

旧数据的 user_id 与 Guest 外键都允许为空。旧版浏览器的房间 localStorage 凭证经 `/api/auth/import-guest` 验证后迁入 HttpOnly 房间 Cookie 并删除原客户端记录；昵称不作为身份依据。新建房间不再向 localStorage 写入敏感凭证。已有匿名 Bearer 接口保留兼容；账号绑定后的身份需当前账号 Session，不可用旧房间令牌绕过登出。丢失旧凭证的匿名记录不能凭昵称领取。

`GET /api/auth/me` 恢复身份，`GET /api/auth/google` 发起登录，`GET /api/auth/google/callback` 完成登录和领取，`POST /api/auth/logout` 撤销 Session。`GET /api/me/history?page=1` 只查当前账号，分别返回每区最多 20 项的创建、参与和结果记录；结果摘要仅用公开投影与自己的聚合结果，不读取原始 Answer 或对方私密选项。`POST /api/me/games/:gameId/replay` 只能为自己的游戏复制已保存题目并建新房间，不调用 Designer。完整结果按现有参与者规则鉴权，公开 `/share` 始终无需登录。

「我的游戏」沿用 `/me`，使用 Created / Joined / Results 三个标签，一次只展示一个列表；桌面两列、手机单列。`/me?tab=results&page=2` 表达当前栏目和已有分页。卡片展示实际模式、对局时间、人数和已有个人结果；创建栏的「按原题再来一局」继续复用已存题目。

从列表进入房间或结果时，导航状态保存来源栏目、页码和列表历史条目标识，并沿房间 → 答题 → 结果的自动跳转保留。列表在异步记录加载后恢复该浏览器标签内的滚动位置，页面内返回、浏览器前进后退以及刷新均可恢复。没有列表来源时，已登录用户返回「我的游戏」，匿名用户返回首页。返回导航不调用退出房间、关闭房间或创建游戏接口。

卡片的 `⋯` 菜单通过 `POST /api/me/history/:section/:recordId/hide` 从当前账号的对应栏目移除记录，其他栏目和其他玩家的记录不受影响；不删除 Game、Room、Participant、Answer 或 Result，也不撤销原题重玩的权限。增量迁移 `009_history_visibility` 创建 `hidden_history_records`，启动时自动执行。历史接口额外返回各栏独立的 `has_more_by_tab`，并在数据库分页前过滤已移除记录。浏览器测试 `frontend/tests/my-games.spec.ts` 覆盖标签键盘操作、两种返回方式、刷新、分页/滚动恢复、状态跳转、直接分享访问和移除记录。

新增迁移 `007_account_identity` 与 `backend/migrations/007_account_identity.sql`，启动自动执行兼容 SQLite/PostgreSQL 的幂等迁移。迁移前建议备份数据库。

账号单元测试使用本地签名的 OIDC 测试响应，不调用 Google 或 AI。浏览器完整验收使用独立临时数据库与测试服务，不在正式服务开放模拟登录入口：

```powershell
# 项目根目录，第一个终端
$env:PYTHONPATH="backend"
.venv\Scripts\python.exe backend/tests/account_browser_server.py

# 第二个终端，进入 frontend
$env:TEST_BASE_URL="http://localhost:8001"
$env:RUN_ACCOUNT_TESTS="1"
$env:PLAYWRIGHT_CHANNEL="msedge"
npm run test:e2e -- tests/account.spec.ts
```

## 第三阶段结果分析

统计和 ResultFacts 先保存，Room 再进入 ANALYZING。分析整局只调用一次，结果持久化；刷新不重复调用。超时、输出无效或接口失败仍进入 FINISHED 并显示普通统计，本局玩家可以主动重试。默认分析超时为 60 秒，可设置 AI_ANALYSIS_TIMEOUT_SECONDS。

分析的结构化输出和提示词均按玩家与发现类型绑定事实引用白名单，公开字段排除私人证据，后端继续校验身份、证据归属和隐私。结果页在分析中每 2 秒读取状态，失败后每 10 秒同步其他玩家的主动重试结果；切回页面也立即读取，后台页面暂停读取。状态读取不会触发模型调用。

`frontend/tests/analysis-status.spec.ts` 覆盖首次分析自动展示、其他玩家重试后私有/公开页面同步。开启 `RUN_LIVE_AI_TESTS=1` 后，该文件还会创建四人经典测试局，验证一次真实分析即可自动展示，不刷新、不重试。

结果页提供角色、群体总结、名场面、真实统计、复制分享文案和下载竖版 PNG。谁最可能的房间结果和公开分享均过滤逐人投票，自投事实不送入解说模型，也不生成自投趣事或自我认知反差。解说版本为 `most_likely_anonymous_v2`，旧版缓存整体隔离；参与者可主动重新生成，读取页面不启动模型调用。完整 Answer 与后台统计保留，无需新增数据库字段。AI 同款游戏复制已保存题目到新的后端草稿，不再次调用生成模型。

普通“一票难分”“每一题”等表达不按数字拦截；明确票数和比例按对应玩家 / 题目的真实统计检查。错误统计句子或泄露个人投票的公开句子局部移除，保留其他分析；身份、结构、证据归属和私有事实引用错误仍整份降级。检查只覆盖指定统计句式，不是完整语义事实证明。

## 局数与购买

支持游客先试玩 1 局，用 Google 创建账号后再解锁 2 局，合计 3 局免费体验；US$4.99 的 10 局包，以及暂定 US$9.99/月的 Plus。账号终身免费总额为 3 局，合并游客实际已用次数，重复登录、跨设备或绑定不会重复赠送。未使用游客额度就登录时，账号仍有完整 3 局。只有成功新建房间（包括按原题重开）使用 1 局；好友参与、已有房间、历史与完整结果免费。会员有效时不消耗次数包，取消只停止续费。

Paddle 配置位置已预留，尚未填写的配置留空，当前购买入口显示尚未开放。实现、接口、迁移与以后配置步骤见 [docs/billing.md](docs/billing.md)。

## 游戏数据与行为

- 完整草稿只保存在后端数据库。当前标签的 sessionStorage 仅保存概要和凭证，刷新可恢复，关闭标签后不保证恢复。有效期两小时；生成阶段不写入正式 Game、Question 或 Room。
- 确认页只展示标题、简介、玩法、题数、人数和氛围，提供创建房间、调整要求、重新生成；不做逐题预览和编辑。
- 确认后复用后端草稿的同一套题目，先保存 Game 和 Question，再创建 Room，不再次调用模型。重复请求使用同一凭证，避免重复游戏或房间；房间创建失败可重试。
- 生成接口使用原生 JSON Schema Structured Output，后端另行校验数量、连续顺序、重复等业务约束。无效输出最多自动修复一次；配置备用接口时网络故障自动尝试备用，均失败后由用户重试。
- 重新生成只提交上一份草稿标识和凭证，后端读取题目避免重复；拒绝标点或空格差异造成的重复；语义近似主要依赖模型指令，未实现语义查重。
- 等待房间的 HTTP / WebSocket 快照不包含题目内容，开始游戏后通过答题流程展示。
- 房间名单开始后冻结，刷新或断线保留席位。所有玩家答完才结算，没有自动弃权。
- 房间身份沿用现有凭证和账号绑定机制，匿名玩家不必登录。答案公开规则固定由后端模式策略控制，答题页和结果页显示规则；确认页与等待房间不再显示私密提示。房间玩法说明按当前界面语言显示，标题、题目和作答保持本局原有内容。WebSocket 只同步名单、阶段与完成进度，不广播个人答案；每个人可以恢复自己的作答，房主不能查看其他人的匿名答案。
- 并列保留所有获胜者；分歧用投票分布熵计算。AI 不参与统计，只基于 ResultFacts 生成娱乐角色，不生成人格诊断。
- PostgreSQL 使用事务锁保护房间写入；Redis 做跨进程通知，短时中断由本机广播和周期快照刷新保底。

第三阶段设计和 API 见 [docs/stage3.md](docs/stage3.md)；第二阶段见 [docs/stage2.md](docs/stage2.md)；多人状态机和事件见 [docs/design.md](docs/design.md)。交互 API 文档：http://localhost:8000/docs 。

## 管理员发放

管理员可从头像菜单的独立「管理员功能」分组进入「管理员后台」，再通过导航栏访问数据分析、博客管理和管理发放。`/admin` 默认打开 `/admin/analytics`；发放入口改为 `/admin/grants`。权限配置、叠加规则及审计接口见 [docs/admin-grants.md](docs/admin-grants.md)。

数据看板展示今日新增用户、累计注册用户、今日创建游戏、今日收入、玩法分布、游戏包销量、Plus 新增订阅、有效 Plus 用户和退款金额，支持最近 7／30 天与正式／测试支付切换。统计来自业务数据库，按北京时间划日。每日用户与游戏趋势保存为历史日汇总；支付金额只来自验证后的通知或与通知匹配的支付平台交易详情，不使用支付成功页访问量或商品标价。历史未保存的金额不会推算，缺失与未关联数据在看板中单独标注。完整口径与通知配置见 [docs/admin-analytics.md](docs/admin-analytics.md)。

## 博客管理

管理员登录后，可通过「管理员后台」导航栏的「博客管理」或 `/admin/blog` 发布和删除文章。发布表单包含标题、分类、摘要、正文、卡片颜色及可选文章地址（留空自动生成）。正文按原文语言显示，保留换行，作为纯文本安全渲染。删除前需要确认；删除后公开列表和文章地址均不再提供该文章。

博客保存于数据库的 `blog_posts` 表，重启后保留。升级启动自动迁移原有三篇多语言文章，仅首次创建表时导入，已删除的文章不会在重启后恢复。发布与删除沿用现有管理员白名单、账号会话及请求来源校验。重复发布相同内容和地址、重试删除均可安全重试。

公开接口：`GET /api/blog/posts`、`GET /api/blog/posts/{slug}`。管理员接口：`GET/POST /api/admin/blog/posts`、`DELETE /api/admin/blog/posts/{slug}`。修改源码后需重新构建前端并重启后端（本地可运行 `./start.ps1`）。
