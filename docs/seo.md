# 首页与博客 SEO

当前规范站点是 **https://www.piksy.party**。首页在构建时预渲染；第二阶段为博客列表和已发布文章提供实时 HTML。首次响应按默认英语读取内容，四种语言的界面切换继续可用，没有生成四套语言网址、hreflang 或多语言 SEO 页面，也不会自动翻译管理员提交的文章。

## 构建与启动

需要现有 Python 后端依赖和 Node 前端依赖。正式构建必须显式设置 `PUBLIC_SITE_URL`（进程环境优先，其次项目根目录 `.env`），用于 canonical、sitemap 和 robots 的 Sitemap 声明。只接受 HTTPS origin，不接受路径、查询参数、本机、IP、示例或常见临时隧道域名。不要把测试部署的域名设为正式 canonical。

```powershell
# 项目根目录
$env:PUBLIC_SITE_URL='https://www.piksy.party'
cd frontend
npm ci
npm run build
cd ..
.venv/Scripts/python.exe -m uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000
```

Python 默认使用根目录 `.venv`，否则使用 `python3`；特殊环境可显式指定 `PYTHON`。`npm run dev` 先导出玩法数据；Vite 开发服务仍是客户端渲染，预渲染验收使用构建产物和 FastAPI。

`./start.ps1` 和本地 `compose.yaml` 使用显式本地预览构建（`npm run build:local`）：生成完整首页正文，但不生成 canonical 或任何 sitemap URL，首页带 `noindex`，robots 不声明 Sitemap。此模式不读取 `.env` 的正式地址，不能用于正式发布。Windows 需要带正式 SEO 的一键构建和启动时，配置 `PUBLIC_SITE_URL` 后运行 `./start.ps1 -Production`。

`compose.production.yaml`、当前域名入口使用的 `compose.tunnel.yaml` 和 `scripts/release.py prepare` 均把 `PUBLIC_SITE_URL` 作为 Docker build arg 传入。生产/域名环境文件中设置：

```dotenv
PUBLIC_SITE_URL=https://www.piksy.party
```

须保持对外域名与规范地址一致。部署其他域名前，由运营者确认 canonical，并确保别名重定向到它。代码不会根据请求 Host、代理头或支付回调猜测 canonical。改地址必须重新构建镜像；仅重启或更改运行时环境不会重写已构建的 SEO 文件。

Docker 通过 Python 临时阶段导出注册表，最终仍只有原来的 Python/FastAPI 服务，不增加 Node 常驻服务。双版本发布读取 Compose 解析后的公开 build arg，完整配置不输出到日志，其余备份、健康检查及切流步骤保留。

## 数据与接管

`scripts/export_game_modes.py` 调用现有 `app.catalog.game_modes()`，与 `/api/game-modes` 共用注册表、名称和描述。导出时禁用 dotenv、强制内存数据库配置，并禁止数据库连接及网络访问；不导入 `app.main`，不启动应用、迁移、后台任务或模型。输出只有公开玩法字段。

每次构建重新生成被 Git 忽略的 `frontend/src/generated/catalog.json`，同时进入浏览器 bundle 和 Vite SSR bundle。首页复用同一个 App、Layout、LandingPage 和 providers，不复制 SEO 专用正文。卡片显示注册表已有玩法说明，交互示例继续复用原有多语言文案。客户端接管后重新请求目录，请求失败时保留构建快照。

预渲染使用英语、浅色、未登录账号状态。首页使用 `hydrateRoot`，首次组件树与服务端一致，effect 执行后恢复语言、主题和 Cookie 账号。原有首屏主题脚本仍可在首次绘制前设置页面颜色；组件图标和语言在接管后更新。存储禁用时仍可恢复 Cookie 登录。普通路由使用 `createRoot`，内部返回首页保留当前语言、主题及账号。

构建输出：

- `dist/home.html`：独立首页 HTML，包含正文、三种玩法说明、导航和首页 canonical。
- `dist/index.html`：原 SPA 入口，其他路由继续使用，没有首页 canonical。
- `dist/sitemap.xml`：构建阶段的首页清单；运行时 `/sitemap.xml` 由 FastAPI 按当前公开文章生成，不能由代理直接替换成这个静态文件。
- `dist/blog-templates.json`：由现有 React 博客组件生成的页面和片段模板、固定站点地址。构建时不读取博客或用户数据库。
- `dist/robots.txt`：允许公开页面及 JS/CSS 抓取，并声明正式 sitemap。

文案或注册表变化后重新构建即可更新。导出、类型检查或渲染失败均以非零状态退出，部署流程不能继续；渲染失败会清理不完整的 dist。FastAPI 显式返回 XML 和纯文本，不落入 SPA；SEO 文件不存在返回 404，首页预渲染缺失返回 503，要求重新构建。

运行时 sitemap 仅包含首页、`/blog` 和当前已发布文章，不写死文章列表。个人中心、后台、草稿、房间、答题及任何结果地址均不在 sitemap 中；应用内部页面的 HTML 响应附带 `X-Robots-Tag: noindex`。robots 仍允许抓取 JS/CSS；noindex 和 robots 均不能替代后端鉴权。

## 第二阶段：实时博客 HTML

构建沿用 Vite SSR 导出的 `BlogPage`、卡片、正文段落、示例、布局和现有文案，生成可填充的模板。生产运行仍只有 FastAPI，不新增 Node 服务或发布时构建任务。镜像、start.ps1、Compose 和 release 流程沿用原构建，自动携带新模板，无需新环境变量或数据库迁移。

`/blog` 和 `/blog/{slug}` 每次请求都通过与公开 API 相同的 `published_posts()` 查询当前文章；正文、相关链接、title、description、canonical 和首屏 JSON 来自同一次数据快照。FastAPI 对 HTML 文本和属性转义，并对 JSON 中的 `<`、`>`、`&` 做安全编码。正文使用 markdown-it-py 渲染 Markdown，支持标题、列表、引用、链接、图片、代码块、表格和删除线，并保留普通换行。HTML 原文被转义，危险链接协议被拒绝；相同的 body_html 同时用于首屏 HTML 和浏览器显示。渲染结果按原文在内存中缓存，类似模板变量的文字不被再次解释。博客发布表单不再要求分类或卡片颜色，公开卡片使用统一的中性样式。

客户端读取公开首屏快照，以英语、未登录状态 hydrateRoot 接管，之后恢复语言、主题和账号，并请求 API 更新文章。内部导航继续使用同一 BlogPage；离开博客会清理其 canonical 和元信息。首页的预渲染及其他路由 createRoot 流程保留。

博客表当前只存已发布文章；管理员编辑器未发布草稿保存在本地，不进入公开 HTML/API/sitemap。发布和删除提交成功后，下一次 HTML 和 sitemap 请求立即反映变化，无需重建镜像；数据修改也同样即时反映，当前后台仍保持既有发布/删除操作，不新增文章编辑功能。两类响应设置 `Cache-Control: no-store`，CDN 不应配置强制缓存绕过它。删除或不存在的文章返回真实 404、noindex 且不带 canonical；尾斜线地址 308 到规范路径。模板缺失返回 503，需重新构建。

上线后在 Search Console 提交 `https://www.piksy.party/sitemap.xml`，检查首页、博客列表及一篇文章的原始 HTML、规范网址与索引状态。Search Console 的账号验证和实际收录需要站点所有者操作，本次代码修改不代表 Google 已收录。

## 验证

```powershell
# 先完成上述正式构建
.venv/Scripts/python.exe -m pytest -q backend/tests/test_seo.py backend/tests/test_blog_seo.py backend/tests/test_blog.py backend/tests/test_release.py backend/tests/test_health.py
cd frontend
node --test scripts/seo-config.test.mjs
```

浏览器验收使用隔离账号测试服务。在项目根目录新终端运行：

```powershell
$env:PYTHONPATH='backend'
$env:PYTHON_DOTENV_DISABLED='1'
$env:DATABASE_URL='sqlite://'
$env:PADDLE_ENV='sandbox'
$env:ACCOUNT_TEST_PORT='8017'
.venv/Scripts/python.exe backend/tests/account_browser_server.py
```

然后在前端目录运行：

```powershell
$env:TEST_BASE_URL='http://127.0.0.1:8017'
$env:PLAYWRIGHT_CHANNEL='msedge'
npx playwright test tests/seo.spec.ts tests/blog-seo.spec.ts tests/blog-admin.spec.ts tests/landing.spec.ts tests/theme.spec.ts tests/account-menu.spec.ts
```

测试覆盖原始 HTTP 正文与 Content-Type、sitemap 范围、禁用 JS、hydration 节点复用及控制台错误、语言偏好、主题、账号恢复、禁用存储、示例卡片、登录、开始游戏及内部返回首页。上线后通过正式域名检查 `/`、`/sitemap.xml`、`/robots.txt`，确认代理未缓存旧 SPA 首页。
