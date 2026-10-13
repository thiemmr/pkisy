# 第二阶段：AI Game Designer

第三阶段已增加 ResultFacts、ANALYZING、结果解说与公开隐私投影；最新结果接口和迁移见 [stage3.md](stage3.md)。以下内容记录之前阶段。

## 目录和边界

```text
backend/app/
  ai/
    provider.py                 LLMProvider + OpenAI 兼容 JSON Schema 请求
    schemas.py                  结构与业务校验
    designer.py                 生成、单次修复、超时、请求合并、日志
    drafts.py                   后端私有草稿和有效期
    prompts/game_designer_v1.py  完整版本化系统提示词
  config.py                     服务端 .env 配置
  migrations.py                 启动时增量迁移
  games.py                      确认保存游戏和题目
  service.py / modes.py / realtime.py  原多人引擎
backend/migrations/002_ai_game_designer.sql
backend/migrations/003_private_game_drafts.sql
frontend/src/
  DesignerPages.tsx             首页、生成中、概要确认
  designerState.ts              草稿和重试凭证的 sessionStorage
  designer.css                  移动端布局
  App.tsx                       原房间、答题、结果和公开分享页
docs/game-generation.schema.json
```

AI 只能返回游戏内容，无法调用数据库或房间工具，不创建房间、不决定开始、不写答案、不计算结果。LLMProvider 是接口替换边界；模式注册继续由原模式模块负责。当前 Schema 固定 game_mode 为 most_likely，未来新增模式需同时提供模式实现、输出校验和前端答题组件。

## 数据库变更

Game 新增 description、source_type（system / ai）、original_prompt、theme、relationship、tone、ai_model、generation_version。内部新增 creation_token_hash（唯一索引）和 draft_fingerprint，用于确认幂等和草稿一致性，不在公开快照暴露。

旧 Game 默认 source_type=system、描述为空；Question、Room、Participant、Answer、Result 语义不变。题目顺序保留 `(game_id, order)` 唯一约束。投票人和被投票人两个维度继续完整保存。

后端新增 game_drafts 临时表：id、token_hash、data JSON（完整校验后的内容和生成元数据）、avoid_questions JSON、expires_at、created_at。仅保存随机凭证的哈希，完整草稿不通过 API 公开。有效期两小时，在新草稿保存时清理过期记录。

启动迁移只增加表、列和索引，不重建表、不清空已有游戏数据。SQLite 使用 BEGIN IMMEDIATE，PostgreSQL 使用事务 advisory lock。当前完整建表脚本见 schema.sql；已有 PostgreSQL 可审阅本次独立增量 SQL。

## Structured Output

完整应用 Schema 在 game-generation.schema.json，由 Pydantic 导出：

- title、description、game_mode、theme、relationship、tone、question_count、questions、adaptation_note，禁止额外字段。
- relationship 为 couple / roommates / classmates / coworkers / close_friends 或 null；tone 为 funny / casual / friendly / chaotic / warm。
- 6～12 道题，默认 8；question_count 必须等于数组长度。
- 每题只有 order 和 content；order 从 1 连续递增，content 以“谁最可能”开头且为单行。
- 拒绝空内容、重复或仅空格/标点不同的题目；换题时也检查 avoid_questions。

向 provider 发送兼容的严格 JSON Schema；部分长度和范围限制转为字段描述，在接收后由应用强制校验。跨字段及安全规则不依赖 Schema 单独保证。拒绝 Markdown 包裹、截断、拒绝回答和无效结构。校验失败携带简短反馈重试一次；再次失败返回可重试错误，不自动保存。

当前接入用户指定的 DeepSeek deepseek-flash，使用 `https://api.deepseek.com/responses` 和 `text.format.type=json_schema`，关闭推理以控制生成耗时。协议参考 [DeepSeek Responses API](https://api-docs.deepseek.com/api/create-response/)。兼容接口也可显式配置 AI_API_STYLE=chat_completions，该接口和模型仍须实际支持严格 JSON Schema；未实现 JSON Mode 降级。

## 提示词

完整文本位于 backend/app/ai/prompts/game_designer_v1.py，版本 game-designer-v1。输入序列化为数据：

```json
{
  "user_prompt": "我们四个舍友，测测谁最可能突然创业",
  "supported_modes": ["most_likely"],
  "default_question_count": 8,
  "min_question_count": 6,
  "max_question_count": 12,
  "language": "zh-CN",
  "avoid_questions": []
}
```

提示词要求识别人群、关系、语气和主题，题目适合选择一名在场玩家，并覆盖不同角度。暂未支持的玩法通过 adaptation_note 说明，适配为可玩的 most_likely 版本；羞辱、诊断、危险行为改成友好的日常场景。后端有明确危险词过滤，未实现独立内容审核服务。

## API

| 方法与路径 | 用途 | 写库 |
| --- | --- | --- |
| POST /api/ai/games/generate | 保存私有草稿并返回概要和凭证 | 仅临时草稿 |
| GET /api/ai/games/drafts/:draft_id | Bearer 草稿凭证读取概要，永不返回题目 | 否 |
| POST /api/games | 确认草稿并事务保存 Game + Question | 是 |
| POST /api/rooms | 按 game_id 创建房间、房主及匿名凭证 | 是 |
| GET /api/health | 数据库/实时模式及 ai_configured 布尔值 | 否 |

生成请求：

```json
{
  "request_id": "81dfd986-5bb4-46d7-a56c-324f55cdab97",
  "user_prompt": "我们四个舍友，测测谁最可能突然创业",
  "previous_draft_id": null,
  "previous_draft_token": null
}
```

request_id 可省略，服务端将生成；前端主动生成用于去重。首次生成无需 previous_draft_*。重新生成和调整要求只发送上一份草稿 ID、凭证；后端读取历史题目和 avoid_questions，模型最多收到最近 120 道排除题目，浏览器不需要知道题目内容。

返回 `{draft_id, draft_token, expires_at, summary}`。summary 只包含 title、description、game_mode、question_count、min_participants、max_participants、tone、adaptation_note。完整生成结果、原始要求和模型版本存在后端草稿中；摘要不是可保存的游戏内容来源。

确认请求为 `{draft_id, draft_token, creation_token}`。服务端校验凭证和期限，重新校验持久化内容，然后从同一份草稿事务写入 Game 与 Question，不再次生成。成功返回 201 的游戏概要，不含 questions。同一凭证、同一草稿返回同一 Game；同一凭证、不同草稿返回 409。过期或无效草稿为 422；客户端试图提交完整内容作为草稿会被拒绝。


创建房间请求：

```json
{
  "game_id": "确认后返回的游戏 ID",
  "game_token": "确认时的 creation_token",
  "nickname": "小王",
  "session_token": "前端生成的另一份随机匿名凭证"
}
```

成功返回 201 `{room, session_token}`。一个生成的 Game 对应一间房间；同一创建流程重试返回原房间。凭证不匹配返回 403。兼容第一阶段 `{title, nickname, game_mode}` 直接创建经典游戏。

生成失败返回可展示的 detail，不暴露密钥或上游响应正文。校验/上游失败 502，超时 504，未配置 503，繁忙 429，请求 ID 复用冲突 409；X-Request-ID 和 X-Error-Code 便于排查。

## 页面和状态

| 路由 | 行为 |
| --- | --- |
| / | 自然语言输入、快捷示例、生成按钮、经典题库入口 |
| /create/generating | 生成阶段提示、禁重复点击、失败重试或返回修改 |
| /create/preview | 标题、简介、玩法、题数、人数、氛围；创建房间、调整要求、重新生成 |
| /create | 保留第一阶段经典题库创建页 |
| /room/:roomId | 原等待房间和邀请 |
| /play/:roomId | 按后端快照逐题投票，动态题数 |
| /result/:roomId、/share/:roomId | 原确定性统计和公开结果 |

生成和预览没有 Room State。创建后仍使用 WAITING → PLAYING → CALCULATING → FINISHED，全部转换由后端控制。复用 participant_joined、participant_left、game_started、answer_submitted、participant_finished、game_finished 等原事件，没有由 AI 发出的房间事件。

确认页没有逐题预览或编辑。题目结构、数量、连续顺序、重复与基础安全检查由系统处理。原客户端完整草稿格式在升级后作废；重新生成一次即可。

完整草稿保存在后端数据库；概要、草稿 ID / 凭证、用户自己的要求、已确认 Game ID 和创建凭证保存在 sessionStorage，刷新可继续。等待阶段所有 HTTP 和 WebSocket 快照的 questions 为 []，另提供 question_count；只有进入 PLAYING 后答题流程才收到题目。生成请求在前端合并，服务端按 request_id 合并并短时缓存；每进程最多 4 个同时生成任务。该限制不是多实例全局限流，缓存也不是跨实例计费去重。

确认与创建分别事务提交。如果后一步失败，UI 保存已确认 Game ID 和凭证重试，不重复生成或保存。成功创建后重返预览可直接进入原房间。

## 超时和日志

单次 provider 请求默认 45 秒，总生成默认 100 秒，前端等待 115 秒。最多一次结构修复，网络失败不自动反复重试。生成阶段文案随时间变化，只表示等待，不虚构上游完成百分比。

JSON 日志包含 request_id、prompt 长度和 SHA256、model、generation_version、latency_ms、status、validation_failed、question_count、error_code。原始 prompt 在普通日志中显示为 [redacted]；用户确认后作为 Game 元数据保存。密钥、上游正文和匿名凭证不写入这些日志。

## 开发和验收

开发顺序：增量模型迁移 → 输出校验和版本提示词 → provider → 私有草稿存储 → 独立确认 API → 前端生成和概要确认 → 原创建房间 → 故障与真实多人验收。

本次验收：43 个后端测试通过；4 个浏览器用例通过，其中真实模型用例调用实际 DeepSeek 接口生成并换题，用四个独立上下文完成 8 题、32 次投票和公开分享。其他 AI 页面故障测试使用明确的测试桩。移动端截图已检查，前端生产构建通过。PostgreSQL / Redis 当前仅提供配置和实现，未在本机实机验收。
