# 谁最可能：第一阶段 MVP

第三阶段已增加 ResultFacts、ANALYZING、结果解说与公开隐私投影；最新结果接口和迁移见 [stage3.md](stage3.md)。以下内容记录之前阶段。

本文记录第一阶段多人引擎设计。第二阶段已增加 AI 内容设计和预览，扩展字段与接口见 [stage2.md](stage2.md)；schema.sql 为当前完整 Schema。下面的房间状态机、事件和统计规则继续使用。

## 目录与边界

`backend/app` 保存模型、模式注册、事务、HTTP 和 WebSocket；`frontend/src` 保存六个页面、API 客户端和房间同步。只实现 `most_likely`。没有 AI、账号、支付、市场和编辑器。

## 数据库 Schema

完整 PostgreSQL DDL 见 `schema.sql`，它从 SQLAlchemy 模型生成。

| 表 | 主要字段与约束 |
| --- | --- |
| games | id UUID 字符串、title VARCHAR(60)、game_mode VARCHAR(40)、created_at TIMESTAMPTZ |
| questions | id、game_id 外键、content VARCHAR(240)、order INTEGER；game_id + order 唯一 |
| rooms | id、game_id 外键、room_code 唯一、host_participant_id 外键、status CHECK、version、created_at |
| participants | id、room_id 外键、nickname VARCHAR(20)、is_host、status CHECK、token_hash 唯一、joined_at |
| answers | id、room_id / question_id / voter_participant_id / target_participant_id 外键、created_at；room + question + voter 唯一 |
| results | room_id 主键及外键、data JSON、created_at；每个房间一份持久化结果 |

昵称按房间不区分大小写排重，由房间锁下的事务校验。所有写入先锁 Room，再校验操作，最后提交。PostgreSQL 使用 `SELECT ... FOR UPDATE`；SQLite 开发模式使用 `BEGIN IMMEDIATE`，只运行一个进程。投票人由匿名凭证确定，不能通过请求体冒充。

## Room 状态机

```mermaid
stateDiagram-v2
    [*] --> WAITING: 创建
    WAITING --> PLAYING: 房主开始 / 2～6 人
    PLAYING --> CALCULATING: 最后一人完成全部题目
    WAITING --> CANCELLED: 房主确认退出
    PLAYING --> CANCELLED: 房主确认退出
    CALCULATING --> FINISHED: 统计及结果落库成功
```

- WAITING：可以加入；普通玩家可主动退出。房主确认退出后整局结束，不转交主持权。
- PLAYING：锁定名单，按题目顺序提交。允许投自己。普通玩家不能退出；房主可确认结束整局。增加成员、改票均拒绝。
- CANCELLED：终态，所有玩家停止答题，拒绝加入和开始，不生成结果。保留参与记录、答案、原房主和创建者归属；已使用局数不退还。重复结束幂等。
- CALCULATING：先提交这个状态，再发 `game_calculating`，随后在新事务中持久化结果。重启自动恢复此状态的房间。
- FINISHED：公开读取持久化结果。重复提交同一答案返回当前快照，不重复写入。

断线不等同于主动退出；刷新、关闭页面和返回首页都保留身份和席位。等待页的退出房间、答题页房主的退出游戏会触发上述规则。房主确认结束时通过 `game_ended` 广播 CANCELLED 状态，其余玩家同步展示结束提示。本阶段没有踢人、代答或超时自动作答。

## WebSocket 协议

路径：`/ws/rooms/{room_id}`。客户端只发送字符串 `ping`，收到 `{ "type": "pong" }`。

```json
{
  "type": "participant_joined",
  "room_id": "room UUID",
  "version": 2,
  "participant_id": "participant UUID",
  "room": {
    "id": "room UUID",
    "title": "今晚，谁最可能？",
    "status": "WAITING",
    "version": 2,
    "participants": [],
    "questions": [],
    "finished_count": 0
  }
}
```

| type | 时机 |
| --- | --- |
| room_snapshot | 连接建立后 |
| participant_joined | 成功加入并提交事务后 |
| participant_left | 等待阶段普通玩家主动退出后 |
| game_ended | 房主确认退出后，房间变为 CANCELLED |
| game_started | 房主开始后 |
| answer_submitted | 一道新答案落库后 |
| participant_finished | 某人完成全部 8 题后 |
| game_calculating | 全部答完，状态已提交 |
| game_finished | 结果已保存，状态为 FINISHED |

公开事件包含名单和完成状态，WAITING 阶段 questions 为空且另有 question_count；开始后才包含题目，不包含 token、token_hash 或任何人的具体答案。事件触发前端重新请求包含自己进度的快照；前端拒绝更小版本的响应，也拒绝旧房间响应。重连采用最多 10 秒的指数退避，页面重新可见时刷新，每 10 秒有一次保底刷新。Redis Pub/Sub 负责跨进程广播，数据库负责恢复真实状态；Pub/Sub 不承担持久化。

## API

所有请求体和响应都是 JSON。匿名身份通过 `Authorization: Bearer <session_token>` 传递。公开 GET 不需要凭证。

| 方法、路径 | 请求 | 响应 |
| --- | --- | --- |
| POST /api/rooms | title、nickname、game_mode（默认 most_likely）、可选 session_token | room + session_token，201 |
| GET /api/rooms/{id} | 可选 Bearer | 房间；有效凭证附带 me 和自己的 answers |
| POST /api/rooms/{id}/participants | nickname、可选 session_token | room + session_token，201 |
| POST /api/rooms/{id}/leave | Bearer | 公开房间快照 |
| POST /api/rooms/{id}/start | 房主 Bearer | 公开房间快照 |
| POST /api/rooms/{id}/answers | Bearer；question_id、target_participant_id | 包含自己进度的房间快照 |
| GET /api/rooms/{id}/result | 无 | 已持久化统计结果 |
| GET /api/health | 无 | database、realtime、status |

可选 session_token 必须是 32～128 位字母数字、下划线或连字符。前端用浏览器加密随机数生成 64 位十六进制 token，先暂存再发起创建或加入；重试复用它以免占用额外席位。未提供时由后端安全随机生成。数据库只保存 SHA-256 哈希。没有用户表或注册登录。

401 表示凭证失效；403 表示非房主操作；404 表示房间不存在；409 表示房间状态、人数、昵称或已有答案冲突；422 表示无效输入、乱序问题或跨房间投票。

## 确定性统计

- 每题返回每人票数（包括零票）、全部并列获胜者和 voter → target 选择。
- 个人总票数为所有题目收到的票；个人标签按本人收到票数降序、题目顺序升序选前三，零票时不制造标签。另返回所有获胜题目（包括并列）。
- 共识：以每题最高票数排序；人数固定，因此等价于最高票比例。
- 分歧：以 Shannon entropy `−Σ p log₂ p` 排序；完全一致为 0，四人各选不同人为 2。
- 并列共识题和分歧题都保留，默认展示最早题目，其余可在完整结果查看。
- 本局总结：在最高共识题中最常成为获胜者的人；同次数保留全部姓名。统计没有使用 AI。

## 页面结构

| 路由 | 内容 |
| --- | --- |
| / | 简短玩法介绍、创建一局 |
| /create | 名称、自己的昵称、固定模式说明 |
| /room/:id | 标题、房间码、链接、名单、加入表单、房主开始、主动退出 |
| /play/:id | 题号与进度、当前题目、选择朋友；完成后等待计数 |
| /result/:id | 总结、个人卡片、共识、分歧、可展开全部题目、分享 |
| /share/:id | 公开展示同一份结果，无需加入 |

页面根据后端状态自动切换；结果直链未完成时提示返回房间。复制在支持 Clipboard API 的浏览器使用剪贴板，手机可用 Web Share API，不支持时展示可选中的链接。

## 开发与扩展

开发顺序：模型 → 房间事务 → 统计 → HTTP → WebSocket → 页面 → 流程测试。`modes.py` 的注册表按 `game_mode` 选择 `questions()` 和 `calculate()`；未来新模式可以注册对应实现，本期不预建其他模式界面或插件架构。
