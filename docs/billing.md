# 局数与支付

## Creem 接入（2026-10-18）

新购买可用 `BILLING_PROVIDER=creem` 切换到 Creem；不设置时保持原 Paddle 行为。不会迁移支付平台上的订阅，也不会重置用户、管理员、免费额度或已购额度。下文 Paddle 章节仅用于原支付渠道。

### 服务器配置

编辑已有的 `/root/pkisy/.env.production`，保留数据库、登录、AI、邮件和管理员配置。填写：

```dotenv
BILLING_PROVIDER=creem
PUBLIC_SITE_URL=https://www.piksy.party
CREEM_ENV=production
CREEM_API_KEY=
CREEM_WEBHOOK_SECRET=
CREEM_GAME_PACK_PRODUCT_ID=
CREEM_PLUS_MONTHLY_PRODUCT_ID=
```

API Key、Webhook Secret、两个 Product ID 从 **同一个 Creem Live 商店**复制；产品 ID 为 `prod_...`，不沿用 Paddle 的 `pri_...`。API Key 仅在后端使用，无需客户端 Token。`PUBLIC_SITE_URL` 是浏览器返回本站的固定来源，不能填写 checkout URL，也不从请求 Host 推断。

`CREEM_ENV=production`（也接受 `live`）连接 `https://api.creem.io/v1`；`test`（也接受 `sandbox`）连接 `https://test-api.creem.io/v1`。测试用 `creem_test_...` Key；正式环境拒绝测试 Key。测试环境允许 localhost 的 HTTP 返回地址，正式环境要求 HTTPS。凭证缺失或配置格式不合法只关闭 Creem 购买，应用仍可启动，日志记录配置提示但不输出密钥。价格查询和下单 API 错误也不会中断游戏或登录。

创建两个 active、无试用期、无用量计费的产品：

| 配置 | 产品 | 价格 | 周期 |
| --- | --- | --- | --- |
| `CREEM_GAME_PACK_PRODUCT_ID` | Game Pack，10 次创建额度 | USD 4.99 | onetime |
| `CREEM_PLUS_MONTHLY_PRODUCT_ID` | Piksy Plus | USD 9.99 | recurring / every-month |

服务端在显示价格和创建 checkout 前校验商品、环境、金额、币种及周期，前端显示美元基础价，最终税费和金额由 Creem 收银台显示。价格查询最多缓存 60 秒，下单时重新检查商品。

生产 Compose 已通过 `env_file` 读取项目目录 `.env.production`，无需再添加 Creem 字段到 `environment`；也不要添加空值覆盖。若服务器曾手动改过 `env_file`，确保它指向 `/root/pkisy/.env.production`。本地 Compose 与 tunnel 配置也已添加 Creem 字段。

### 管理员零元结账测试

登录 `ADMIN_USER_IDS` 中的管理员账号，从后台导航打开 **支付测试**（`/admin/payment-test`）。普通用户和游客看不到测试按钮；配置、下单和测试订单查询均由后端校验登录身份与管理员权限，分别返回 401/403。商品 ID 不通过公开支付配置返回。

在当前 Creem 环境对应的商店创建一个独立商品：**USD 0、onetime、active**，关闭试用期、用量计费与自选金额。不得复用游戏包或 Plus 商品。Creem [创建商品文档](https://docs.creem.io/api-reference/endpoint/create-product)允许 `price=0`。将它的 Product ID 写入服务器原有 `.env.production`：

```dotenv
CREEM_ADMIN_TEST_PRODUCT_ID=prod_你的零元商品ID
```

保留 `BILLING_PROVIDER=creem`、正确的 `CREEM_ENV`、API Key、Webhook Secret、`PUBLIC_SITE_URL` 和管理员配置。测试入口只需这些凭证和零元商品即可启用，不要求先配置两个收费商品。正式站测试可保持 `CREEM_ENV=production`，无需切换整个网站的支付环境。留空测试商品 ID 即禁用新的测试结账。

更新代码后按原部署流程重新构建并重建容器；生产 Compose 的 `env_file` 自动传入新配置，本地和 tunnel Compose 也已显式接入。只修改环境变量时也需重建容器，单纯 restart 不会重新读取环境。镜像构建文件无需新增逻辑。启动时自动执行幂等增量迁移 `020_admin_payment_test`，为现有订单补 `is_admin_test=false`，保留已有数据。部署前照常备份数据库。

点击“开始零元结账测试”会由服务器校验商品并创建数量为 1 的 Creem checkout，返回 `/admin/payment-test?purchase=...`。请求只接受幂等 token，商品、价格、到账账号和 10 局额度均由服务器决定；重试复用原订单。跳转返回不发放额度，只有已验签、匹配本地订单的零元 USD 完成事件才为**发起测试的管理员账号增加 10 局可实际使用的额度**。重复事件不会重复发放。不需要另设 Webhook，复用下文地址的 `checkout.completed` 事件。

订单和零金额流水保留审计标记，后台收入、销量和新会员统计排除这些订单。关闭入口、修改测试商品或撤销管理员权限后，已经创建的订单仍可通过真实签名回调完成；撤权后不能继续下单、恢复结账或查询测试订单。测试额度不自动回收。

验收时分别用管理员、普通账号和未登录状态访问入口，完成一次结账后检查本站显示已到账及游戏包增加 10 局，再重放同一有效事件确认额度不再增加。零元商品只验证结账、回调和到账链路，**不能证明真实银行卡扣款、税费或订阅续费正常**；这些仍需 Creem Test Mode 或独立的真实支付验收。

### 回调与交付

在 Creem 的 Developers / Webhooks 中创建 HTTPS 目标：

```text
https://www.piksy.party/api/billing/creem/webhook
```

订阅 `checkout.completed`、`subscription.paid`、`subscription.active`、`subscription.update`、`subscription.scheduled_cancel`、`subscription.canceled`、`subscription.expired`、`subscription.paused`、`subscription.past_due`、`subscription.unpaid`、`subscription.trialing`（以后台提供的事件为准）。保存该目标的签名 Secret。不要在 Cloudflare 给这个路径加浏览器验证码；每次通知由后端对原始正文验证 `creem-signature` 的 HMAC-SHA256。

后端生成固定商品、数量为 1 的 checkout，写入账号与本地订单关联，然后把 Creem 返回的 HTTPS 收银台地址交给浏览器。付款后返回 `/me?purchase=本地订单ID`；该页面只查询已登录账号自己的订单。地址里的 checkout_id、signature 和其他参数不授予权益。

Plus 未付款时再次点击购买，会按当前登录账号找回原待付款订单，并向 Creem 查询状态后继续原收银台。关闭标签页、清除 sessionStorage 或换设备造成请求 token 变化，也不会创建第二份订阅。只有 Creem 明确返回 expired 才释放旧订单并允许重新下单；查询失败或创建结果不明时保留订单防止重复付款。Creem 已完成结账但 Webhook 尚未到账时，进入本站订单确认页等待同步；checkout.completed 已到而 subscription.paid 未到时也复用原订单。历史其他支付平台的待处理订单仍需核对，不会自动转为 Creem 订单。此修复部署后可直接找回已有 Creem 待付款订单，无需删除数据库记录或修改环境配置。

游戏包只在签名正确、环境/商品/数量/账号/checkout 匹配且订单已 paid 的 `checkout.completed` 后增加 10 次。Plus 的已付费截止日期只由 `subscription.paid` 更新；`subscription.active` 和结账返回都不能凭空延长权益。事件去重与发放处于同一事务；不同事件 ID 重复报告同一 checkout 也不会重复增加额度。周期末取消保持已付费权益，真正 canceled/expired/paused 后停用，past_due 不延长未支付周期。乱序通知不会覆盖较新的订阅状态。

超时后未知结果的 checkout 保留 CREATING，避免再次发起收费；之后可用签名通知恢复关联。若无通知，须在 Creem 后台核对并重放真实事件，不要直接清除记录重买。已有可用 checkout 会复用，只有平台明确返回 expired 后才会替换。订阅通知先到但尚无订单关联时返回 409，等待平台重试。

### 数据与现有订单

启动自动执行增量迁移 `018_creem_billing`：只为订单添加 provider、checkout_url，为订阅添加 provider、customer_id。既有订单和订阅标为 paddle，原有数据不删除；独立 PostgreSQL 脚本位于 `backend/migrations/018_creem_billing.sql`。Creem 订单的 transaction_id 字段保存 checkout ID。

当前每个实例启用一个购买渠道。切换到 Creem 后不会接收 Paddle 回调；已有真实 Paddle 订阅需要继续由原服务处理回调与取消，或先与客户安排迁移，不能直接切换后放任旧订阅自动扣费。应用保留原权益记录，并拒绝向错误的平台发送取消请求；原订阅可通过原收据管理。

退款和争议仍由商家在相应支付后台处理；本次没有实现 refund.created/dispute.created 的自动权益回收。退款后需要人工核对并调整相关权益，不能把这两个事件的 200 响应当作已经执行退款扣减。

### 发布与验证

先将本地修改提交并推送 GitHub，再由你在服务器备份现有数据库、同步代码。更新命令不负责创建云端商品或填写凭证：

```bash
cd /root/pkisy
git pull --ff-only
docker compose -p piksy --env-file /root/pkisy/.env.production -f compose.production.yaml config --quiet
docker compose -p piksy --env-file /root/pkisy/.env.production -f compose.production.yaml build --pull app
docker compose -p piksy --env-file /root/pkisy/.env.production -f compose.production.yaml up -d --no-deps --no-build --force-recreate app
docker compose -p piksy --env-file /root/pkisy/.env.production -f compose.production.yaml logs --since=5m --tail=80 app
curl -fsS https://www.piksy.party/api/billing/config
```

任何一步失败就停止。重建 app 会短暂中断，保持原项目名与数据库卷。配置应返回 `provider: creem`、正确环境和 `checkout_enabled: true`；这仅表示字段就绪。还需验证 Creem 商店上线状态、真实商品、收银台、通知交付和到账。用测试商店验收两种产品、重放通知和取消续费；自动化测试使用模拟 API/签名数据，不能代替真实商店验收。

官方依据：[创建收银台](https://docs.creem.io/api-reference/endpoint/create-checkout)、[商品查询](https://docs.creem.io/api-reference/endpoint/get-product)、[通知签名和事件](https://docs.creem.io/code/webhooks)、[周期末取消](https://docs.creem.io/api-reference/endpoint/cancel-subscription)、[测试环境](https://docs.creem.io/getting-started/test-mode)。

## 已实现的规则

每个稳定游客身份可先试玩 1 局。用 Google 创建账号后，终身免费总额度为 3 局，合并游客实际使用的 1 局后剩余 2 局；未试玩就登录时仍保有完整 3 局。重复登录、重复绑定和跨设备不会另赠额度；已有账号的免费总额继续为 3 局。Google 与邮箱认证沿用现有验证后的账号关联规则，不按登录方式分别发放免费额度。退出登录会更换身份以保护隐私，同时保留最多 1 局已使用的游客额度基线。

成功创建新 Room 使用 1 局，包括「按原题再来一局」。额度账本以 room_id 为唯一键；房间、主持人和扣减在同一数据库事务中保存。请求重试返回原房间，建房失败全部回滚。生成与重新生成不扣局，但开始生成前需要有可用创建权益。Plus 有效时优先使用订阅，不扣免费或游戏包次数；到期再使用剩余免费次数、游戏包次数。没有月度创建总数上限，单房间的题量、人数和生成重试规则保持原样。

加入、答题、继续已有房间、完整结果、公开分享、历史查询和移除列表记录不检查额度。移除记录不退还已经用过的次数。GameModeHandler 和 WebSocket 的 participant_id 协议没有加入计费逻辑。

启动迁移会将已有可验证创建归属的 Room 记为历史免费使用；未关联身份的旧记录不会被删除，也不会凭昵称分配归属。旧房主凭证导入时补记一次历史创建。既有历史超过 3 局时，免费剩余为 0，原房间与结果仍可访问。

## 数据与接口

- BillingWallet：匿名/账号钱包，已用免费局数、购买剩余局数。
- RoomCharge：每个房间一条记录，来源为 free / pack / plus。
- BillingPurchase：服务端商品、账号、请求标识、Paddle 交易与订阅关联。
- BillingSubscription：订阅状态、当前周期截止时间、取消续费标记、通知时间。
- BillingEvent：已处理通知，用于去重；不同通知重复报告同一交易也不会重复发放。

`GET /api/auth/me` 附带当前额度。`GET /api/billing` 返回额度和购买是否开放。`POST /api/billing/checkout` 仅接受 pack / plus 和幂等 request_token，后端从 Session 获取账号。`POST /api/billing/subscription/cancel` 取消当前账号的下一周期续费。`POST /api/billing/paddle/webhook` 处理签名验证后的支付通知。

数据库变更为 `011_billing`。SQLite / PostgreSQL 启动自动迁移；PostgreSQL 独立增量脚本为 `backend/migrations/011_billing.sql`，完整 Schema 为 `docs/schema.sql`。

## Paddle 环境配置

运行时必须明确设置 `PADDLE_ENV=sandbox` 或 `PADDLE_ENV=production`；`live` 是 `production` 的别名。缺失或拼错会停止启动，不会自动选择支付环境。前后端校验密钥与环境匹配，服务端请求带 `Paddle-Version: 1`。

| 环境 | API Key 前缀 | Client Token 前缀 | 后端 API |
| --- | --- | --- | --- |
| sandbox | `pdl_sdbx_` | `test_` | `https://sandbox-api.paddle.com` |
| production（Live） | `pdl_live_` | `live_` | `https://api.paddle.com` |

此前 Sandbox 商品的 IDs 见 [映射](paddle-product-map.md)，不能直接用于 Live。环境变量为：

- `PADDLE_API_KEY`：只在后端读取。
- `PADDLE_CLIENT_TOKEN`：公开客户端 Token，经 `/api/billing/config` 返回；不写进前端源码。
- `PADDLE_GAME_PACK_PRICE_ID` / `PADDLE_PLUS_MONTHLY_PRICE_ID`：所选环境中的真实 Price IDs，不使用虚构占位 ID。
- `PADDLE_WEBHOOK_SECRET`：当前通知目标的 Secret。未配置时，价格预览可用，购买保持禁用，Webhook 返回 503。

**Sandbox Dashboard 设置：**

1. Sandbox Dashboard → Checkout → Checkout settings → **Default payment link**，填写本地测试站点，例如 `http://localhost:8000/`。Sandbox 支持 localhost，本项目不会通过 API 修改该设置。
2. 有公网 HTTPS 站点或 tunnel 后，在 Developer tools → Notifications 创建 URL 目标 `https://你的站点/api/billing/paddle/webhook`，填入对应 `PADDLE_WEBHOOK_SECRET` 并重启后端。Paddle 无法访问用户电脑的 localhost。
3. 订阅 `transaction.created`、`transaction.updated`、`transaction.completed` 及 `subscription.created`、`subscription.activated`、`subscription.updated`、`subscription.past_due`、`subscription.canceled`、`subscription.paused`、`subscription.resumed`。

## 正式站点开启 Live

在服务器 `/root/pkisy/.env.production` 中保留已有数据库、登录、邮件和管理员配置，仅填写或更新以下支付字段。生产 Compose 从该文件读取支付配置，不再用空值覆盖。

```dotenv
PADDLE_ENV=production
PADDLE_API_KEY=替换为Live后台的pdl_live_开头API密钥
PADDLE_CLIENT_TOKEN=替换为Live后台的live_开头客户端Token
PADDLE_WEBHOOK_SECRET=替换为Live通知目标的签名密钥
PADDLE_GAME_PACK_PRICE_ID=替换为Live游戏包的pri_开头价格ID
PADDLE_PLUS_MONTHLY_PRICE_ID=替换为Live月订阅的pri_开头价格ID
```

这些是说明性占位符，必须替换后再启动。保留空凭证时结账关闭；填入不匹配环境的凭证时启动失败，错误不会回显密钥。

1. 在 Paddle Live 后台配置正式网站域名并完成所需审批。Default payment link 使用包含 Paddle.js 的正式页面，例如 `https://www.piksy.party/price`。Live 不能使用 localhost。
2. 创建 Live 商品和价格。当前业务校验要求 Game Pack 为 **USD 4.99 一次性付款**，Plus 为 **USD 9.99 每月**；两者均为 active 且无试用期。填写 Price ID（`pri_...`），不是 Product ID。显示给访客的本地货币和税费仍由 Paddle 计算。
3. Live API Key 需要读取价格、创建交易和更新订阅的权限。创建对应 Live 客户端 Token；API Key 和 Webhook Secret 只留在服务端。
4. 在 Live 通知设置创建 `https://www.piksy.party/api/billing/paddle/webhook`，选择真实事件投递，并订阅上面列出的交易与订阅事件。将这个目标的 Secret 写入配置；不要沿用 Sandbox Secret。
5. 更新代码并重新构建应用镜像，重建应用容器。操作命令见 [生产部署指南](deploy-digitalocean.md)。配置接口 `/api/billing/config` 应返回 `environment: "production"`、`preview_enabled: true`、`checkout_enabled: true`；这只证明配置齐全，不证明 Paddle 已批准或付款成功。
6. 部署后分别验收两种套餐的结账和签名通知到账，确认重复投递不重复发放、取消订阅在周期末生效。自动化测试模拟了 Paddle，不代表完成真实 Live 收款验收。

Sandbox 与 Live 的账号、价格和通知配置相互独立，勿在正式数据库中反复切换环境。已有测试订单或测试赠送权益不会因切换环境而自动转换成 Live 订单，也不会自动删除。

依据：[Paddle 上线说明](https://developer.paddle.com/build/go-live-checklist/)、[Paddle.js 环境配置](https://developer.paddle.com/paddle-js/methods/paddle-environment-set/)。

2026-10-17 本地验证：后端 billing 与 paddle_catalog 共 74 项通过；Chrome 浏览器支付集成 15 项通过；前端 TypeScript 与生产构建通过。生产 Compose 用虚构凭证分别验证 Sandbox、Live 配置传入，确认支付、管理员与邮件字段不被覆盖。下单、通知和浏览器 Paddle SDK 均使用模拟数据，未向真实支付 API 下单，也未部署到服务器。

## Pricing 与结账

首页 `/#pricing` 和额度弹层复用 `PricingCards`，展示 Free / Game Pack / Piksy Plus。Free 不经过 Paddle；游客使用现有登录入口，已登录用户进入 `/app`，原有匿名游戏入口保持可用。

`frontend/src/paddle.ts` 使用 `@paddle/paddle-js`，通过模块级 Promise 只初始化一次。`GET /api/billing/config` 只返回公开配置与经过校验的国家提示；支持的 ISO 国家码来自 `x-vercel-ip-country`，其余情况省略 PricePreview 的 address，让 Paddle 按访客 IP 判断。每个价格直接显示对应 `lineItems[].formattedTotals.total`，不进行本地汇率、税费或金额格式化。预览失败显示默认基础价格与重试提示，购买禁用，避免以错误价格引导付款。

结账 POST 携带当前预览的 price_id，服务器校验它与方案配置一致，再检查 Paddle 实际基础价格、周期和无试用期。服务端使用当前 Session 用户建立持久化订单与 Paddle transaction。前端以该 transactionId 打开官方 Checkout，设置 `displayMode: overlay`、`variant: one-page`，预填当前登录用户邮箱；不同时传入 items 覆盖服务器 transaction。

成功地址复用 `/me?purchase=<订单标识>`。`PaymentConfirmation` 轮询 `GET /api/billing/purchases/{purchase_id}`，只能查询当前账号自己的订单。地址参数和 checkout.completed 均不能开通权益；只有 Webhook 已入账才展示确认成功。超时提供稍后查询和重试，历史记录保持可访问。

原始通知正文进行 HMAC-SHA256 验签，时间戳允许 5 分钟偏差，单通知最大 256 KiB。服务端核对订单、商品、数量与账号归属；只有 completed 交易发放游戏包。订阅根据已验证通知更新，过期不再获得新建权益，past_due 不延长未支付周期。浏览器 checkout.completed 只触发查询，不直接增发次数或开通 Plus。

服务端创建交易超时时不会自动再次创建交易；保留待确认订单，后续 transaction.created / updated / completed 通知可恢复交易标识。若通知也未到达，需要在 Paddle 控制台检查交易并重放通知，不能把网络超时当成确定未支付。

取消请求使用 next_billing_period；本周期仍可使用。购买属于当前 Session 账号，游戏邀请者和公开结果访问者始终无需购买或登录。

## 验证（2026-09-30）

- 真实 Sandbox API：已读取两个现有商品价格，并配置真实 Client Token / Price IDs。
- 真实浏览器：Pricing 加载正常；Paddle.PricePreview 实际返回 `$4.99` / `$9.99`，页面两个价格节点的 `data-price-source` 均为 `paddle`。
- 后端本地测试：109 项通过（billing、auth、email_auth、paddle_catalog），覆盖免费额度、匿名绑定、账户隔离、幂等、余额保留、订阅到期/取消、签名与配置校验。通知使用本地测试 Secret 签名，非 Paddle 实际投递。
- 浏览器本地测试：10 项通过（billing.spec.ts 与 paddle.spec.ts）。覆盖手机明暗主题、匿名额度流程、JPY/KRW 原样格式化、无国家时省略 address、初始化仅一次、两种套餐的价格匹配/Overlay/one-page/邮箱预填、跳转已有账号页，以及服务端确认前不展示到账。Checkout 在这些自动化测试中明确使用 Mock。
- 前端生产构建通过。

2026-10-01：Webhook Secret 已配置，服务已重启，`checkout_enabled=true`。已补齐交易与订阅生命周期事件。通过 Paddle Sandbox 官方模拟器向已配置的公网 tunnel 投递 `transaction.completed`，运行状态 completed、事件状态 success，证明远程投递和本地签名验证通过。模拟器使用示例交易，没有为任何用户发放购买额度。

**真实 Overlay 付款及真实订单到账仍未验证**，官方模拟通知成功不能代替完整结账验收。公网 tunnel 必须保持运行。

后续验收：两种套餐分别通过 Sandbox Overlay 完成测试卡交易；验证 `/me` 先等待后确认；重放同一 transaction.completed 时 Game Pack 仍只增加 10；通过 Sandbox subscription.canceled 验证 Plus 关闭且 Pack 剩余额度保留。测试卡与操作以 [Paddle Sandbox 文档](https://developer.paddle.com/concepts/sell/sandbox/) 为准。

参考：[PricePreview](https://developer.paddle.com/paddle-js/methods/paddle-pricepreview/)、[Checkout.open](https://developer.paddle.com/paddle-js/methods/paddle-checkout-open/)、[通知验签](https://developer.paddle.com/webhooks/about/signature-verification/)。
