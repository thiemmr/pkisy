# 管理员数据看板

入口：头像菜单 → 管理员后台 → 数据分析，或 `/admin/analytics`。博客管理与管理发放位于同一独立导航栏。权限沿用 `ADMIN_USER_IDS` 与服务端 Session 校验。匿名返回 401，普通用户返回 403，不向非管理员发起数据请求。

接口：`GET /api/admin/analytics?days=30&environment=production`。区间只允许 7 或 30 天；支付环境为 `production` 或 `test`。返回汇总，不返回邮箱、用户明细或原始支付通知。响应不缓存到浏览器。

## 统计口径

时间统一为 Asia/Shanghai（UTC+8），区间包含今天；今日指标从当地零点统计到响应生成时间。切换区间影响玩法分布、每日趋势及收入与订阅区间指标。顶部今日指标不随区间改变。

| 指标 | 来源与定义 |
| --- | --- |
| 今日新增用户 | `users.created_at` 落在今日；不含匿名 Guest |
| 累计注册用户 | 截至当前的 User 记录数，包含已停用账号 |
| 今日创建游戏、玩法分布 | `games.created_at`，包含已确认的 AI 游戏与经典游戏；不计临时草稿，房间复用不重复计游戏 |
| 今日／区间收入 | 已关联业务订单的已验证支付流水，按币种累加实付金额，含税，未扣退款或平台费用，不是净利润 |
| 游戏包销售数量 | 区间内首次完成支付的 pack 订单数，不是赠送次数或游戏额度数量 |
| Plus 新增订阅 | 区间内首次完成支付的 plus 订单数；首次支付时间单独记录，续费不会刷新此时间 |
| 有效 Plus 用户 | 当前 ACTIVE 用户中，具有未到期 active/past_due 付费订阅或赠送 Plus 的去重人数，与现有权益判定一致；包含测试权益，不随支付环境或日期区间改变 |
| 退款金额 | Paddle 已 approved 的 refund 调整、Creem succeeded 的 refund.created；待审批、拒绝、credit 和争议不作为退款；部分退款按实际金额统计 |

不同币种不相加或换算，金额以最小货币单位整数保存。前端按 ISO 货币小数位格式化，包括 JPY。支付和退款分别显示，不自动修改退款后的权益。

## 金额来源与缺失处理

新增 `billing_ledger` 以支付平台、环境、业务交易／退款 ID 去重。订单归属校验与通知签名校验通过后才落库。支付成功页、查询订单状态、订阅 active 通知、发放赠品均不能增加收入。

- Paddle：`transaction.completed` 且状态为 completed 时保存 `details.totals.grand_total` 与 `currency_code`；续费单独入账。退款读取 adjustment 的 `totals.total`。
- Creem：checkout 的 `order.amount_paid` 与 subscription.paid 的交易实付额。两类通知共用交易 ID 去重；Plus checkout 没有交易 ID 时等待 subscription.paid，避免重复计账。**不使用 `order.amount` 或 product.price 代替实付金额。**
- Creem 通知缺少实付额且有交易 ID 时，在权益事务提交后调用只读 `GET /v1/transactions?transaction_id=...`。核对交易 ID、环境、客户、订单／订阅归属及状态后补全。网络失败不影响权益入账，仍标记金额缺失；重放原通知可重试补全。
- 退款通知先到时保留待关联记录；后续收到对应交易通知自动关联。无法关联本站订单的退款不加入金额，并在看板标出数量。

`analytics_state` 保存首次启用时间。旧订单没有实付额、首次支付时间或环境信息时，不按下单时间、标价或当前支付环境猜测；看板展示历史未纳入流水数量和缺失记录数。已有真实通知可由支付平台重放补齐，当前实现不批量导入远端历史订单。

金额区域展示已记录金额，缺失记录不当作零。没有可用金额而存在缺失记录时显示 `—`；没有流水时显示「无已记录金额」。看板标注启用时间及历史数据可能不完整。

## 历史趋势与迁移

`019_admin_analytics` 自动新增 `billing_ledger`、`analytics_daily`、`analytics_state`，为订单增加可空首次支付时间和环境，并增加日期索引。启动前备份数据库。迁移可重复执行，不修改旧订单状态、余额、订阅或原有游戏。

用户与游戏的已结束日期在首次查询时按索引范围回填日汇总，之后从 `analytics_daily` 读取；今天实时汇总。此流程按需运行，无需配置定时任务。金额按带索引的事件日期范围聚合，因此迟到、乱序和补全通知可立即体现在下一次刷新中。如人工更改历史用户／游戏创建时间，需清理相应 `analytics_daily` 日期使其重算。

## 支付平台通知配置

部署后在正在使用的支付平台检查通知订阅：Paddle 需要原交易／订阅事件及 `adjustment.created`、`adjustment.updated`；Creem 需要原 checkout／subscription 事件及 `refund.created`。本次代码更新不修改远端支付账户配置。未订阅退款通知时无法完整统计退款。

字段依据：[Paddle transaction.completed](https://developer.paddle.com/webhooks/transactions/transaction-completed/)、[Paddle adjustment.created](https://developer.paddle.com/webhooks/adjustments/adjustment-created/)、[Creem Webhooks](https://docs.creem.io/skills/creem-api/WEBHOOKS)、[Creem API Reference](https://docs.creem.io/skills/creem-api/REFERENCE)。
