# 第三阶段：AI Result Analyst

## 实际代码和复用边界

第一阶段的 `modes.py` 继续计算真实票数、并列、共识和分歧；`service.py` 保留房间事务及原答题流程。第二阶段 `ai/designer.py`、`ai/provider.py`、后端私有草稿、确认与创建接口继续使用，生成确认页仍不提供题目内容。

第三阶段新增：

```text
backend/app/
  result_aggregator.py             ResultFacts 与确定性事实整理
  analysis_jobs.py                 持久化分析任务、抢占、租约、超时、降级
  results.py                      玩家与公开结果的独立投影
  ai/analyst.py                   整局一次 Structured Output 调用
  ai/analysis_schemas.py           输出结构、身份、事实、隐私与局部降级
  ai/analysis_grounding.py         对应玩家 / 题目的显式统计断言检查
  ai/prompts/result_analyst_v1.py  完整版本化系统提示词
backend/migrations/004_result_analyst.sql
backend/tests/test_analysis.py
backend/tests/test_analysis_claims.py
frontend/src/
  ResultEnhancements.tsx           状态、重试、分享文案、同款与事件
  shareCard.ts                    本地 Canvas 竖版 PNG
  analysis.css                    角色与名场面样式
```

修改现有 `models.py`、`migrations.py`、`service.py`、`main.py`，以及前端结果页和房间状态导航。Provider 仅增加通用 Schema 名称和 token 用量解析，不新增模型厂商依赖。

## 数据库 Migration

- `result_facts`：room_id 主键/外键、facts_version、完整事实 JSON、created_at。
- `result_analyses`：id、room_id、analysis_version、model、status、group_summary、participant_results、interesting_findings、share_text、share_evidence_ids、error_code、attempt_count、lease_token、lease_expires_at、input_tokens、output_tokens、latency_ms、created_at、updated_at。
- `(room_id, analysis_version)` 唯一约束；status 只能 pending / processing / completed / failed。
- `result_events`：事件 UUID、room_id、event_type、created_at，用于结果访问、分享访问、复制文案与实际创建同款的后续漏斗统计。不记录玩家原始答案、IP 或用户账号。
- Room 的 CHECK 约束允许新增 ANALYZING，其余字段和原表数据保留。

PostgreSQL 增量 SQL 在 `backend/migrations/004_result_analyst.sql`。SQLite 在启动迁移中事务重建 rooms 的状态约束，并保留所有原 ID、房主关联与外部引用；事务完成前执行 foreign_key_check，失败回滚。升级前已备份当前数据库。完整当前 DDL 在 `docs/schema.sql`。

## ResultFacts Schema

完整导出在 `result-facts.schema.json`，核心字段：

```text
room_id, facts_version
 game: title, theme, relationship, tone, game_mode
 participant_count, question_count
 participants[]:
   participant_id, nickname
   total_votes_received, self_votes, votes_from_others
   top_questions[]: question_id, question, votes, total_voters, ratio
   self_other_differences[]:
     question_id, question, self_selected, votes_from_others, other_voters, kind
 question_results[]: 逐题分布、获胜者、最大票数、总人数、熵
 highest_consensus, highest_disagreement
 unanimous_questions, concentrated_questions
 evidence[]: id, kind, participant_id, private, text, question_id
```

逐题票数复用现有模式统计结果，不让模型再计算。自投按 Answer 的 voter_participant_id 与 target_participant_id 相等确定。

个人最多三个高票题目按收到票数降序、题序升序选择，零票不制造高票标签。self_only 表示本人选择自己而其他人都未选择本人；others_recognize 表示本人未选择自己而至少三分之二其他人选择本人。concentrated_questions 阈值为 75%，unanimous_questions 要求全票；共识与分歧沿用第一阶段并列和分布熵规则。

事实输入不包含原始 Answer、逐个投票人到被投票人的列表、谁投了谁的 choices 或玩家匿名凭证。自投反差属于私有事实；其余角色亮点和共识分歧属于公开聚合事实。

## AIResultAnalysis Schema 与事实约束

完整导出在 `result-analysis.schema.json`：

```text
group_summary: headline, description, evidence_ids
participant_results[]:
  participant_id, role_name, role_tagline, summary
  highlights, fun_fact, fun_fact_evidence_ids
interesting_findings[]: type, title, description, evidence_ids
share_text, share_evidence_ids
```

`highlights` 是事实编号列表，不是模型自由编写的数字文案。后端按编号从 ResultFacts 渲染真实的“票数 / 人数”亮点。模型生成角色、短句和故事，不能修改真实统计。

原生请求 Schema 将 participant_id 限定为本局真实 ID；个人卡片以 anyOf 绑定玩家 ID 与本人的亮点 / 趣事证据编号，群体总结与分享编号限于公开事实。应用再次检查玩家集合精确一致、无遗漏/重复、证据存在、个人引用属于本人、公开字段不得引用私有事实。结构、身份、证据归属、公开字段引用私有证据与基础恶意内容错误仍整份拒绝。偶然出现在公开文案中的自投或具体个人选择按句删除，不展示敏感句子，保留通过检查的其余分析。

数量检查不再提取全文数字与一个允许集合比较。“每一题”“同一题”“一票难分高下”等普通表达不触发统计检查。明确的“获得 N 票”“N/M 人选择”“本局有 N 人 / N 道题”等断言，检查对应玩家的总票数或对应题目的分布；文案指定的完整题目或题序优先于引用列表，另一个玩家或另一道题中的同一个数字不能用于放行。其他人数只在明确写“其他 N 人”时核对，不作为通用允许值。

全票和唯一赢家同样按对应题目 / 总票数检查；声称每道题全票时检查全部题目。不能定位统计对象或统计不符的句子被移除，其余句子保留；整段没有剩余内容时用中性文案或真实总票数替代。私有趣事全部被移除时返回 null，亮点仍由原事实编号渲染。不会为修正句子再次调用模型，也不修改任何统计或原始答案。

新 Facts 的 evidence 记录 question_id，旧 Facts 缺少此字段时默认 null 并通过原题文字恢复题目关联。数量始终取自结构化统计字段，不从证据文案中推算；无需数据库结构迁移，也不重算旧局。

每人最多四个亮点；群体和发现可引用最多十二项事实。只有自投支持的角色不能声称拥有“群众基础”或被其他人提名，不合格句子局部降级；私有趣事仍可以解释自投反差。显式统计检查覆盖指定中文句式，不是完整的自然语言事实证明；未识别的改写与自由语言语义仍依赖提示词，不能宣称已经实现完整语义校验或专业内容审核。

## Result Analyst Prompt

完整文本在 `ai/prompts/result_analyst_v1.py`，版本 `result-analyst-v1`。要求：

- 只理解系统计算的事实，不重新统计、不新增玩家、不控制业务。
- 角色按本局主题和真实高票问题动态创造；零票玩家友好保留，不随机强贴标签。
- 个人角色与总结引用对应证据，分清自投和他人选择。
- 尊重并列；最高共识不自动等于全票；熵为零不虚构分歧。
- 风格自然、轻松、轻微吐槽，禁止羞辱、人格诊断与严重关系猜测。
- 群体总结、普通发现、分享文案只引用公开聚合事实；fun_fact 和 self_perception 发现可以引用私有反差。

一次调用覆盖整局所有玩家，Structured Output + Pydantic 校验。失败直接降级；不自动追加第二次模型调用。成功结果落库后不会因为结果页刷新重新生成。

## 状态机与任务恢复

```mermaid
stateDiagram-v2
    WAITING --> PLAYING: 房主开始
    PLAYING --> CALCULATING: 全员完成
    CALCULATING --> ANALYZING: 统计、Facts、pending 任务持久化
    ANALYZING --> FINISHED: 分析成功或失败
    FINISHED --> ANALYZING: 玩家主动重试失败的分析
```

先提交统计和事实，后运行独立异步任务；最后一题 HTTP 请求不会阻塞等待模型。结果页在 ANALYZING 时已经可以看到统计，AI 完成后自动更新。

任务通过房间事务锁与数据库状态抢占，租约持有者才能提交结果。同一进程同时最多两个分析。多个进程共享同一数据库即可避免同时处理同一个任务；Redis 继续负责房间事件通知。

pending 任务重启后继续执行；processing 的进程意外中断后，租约到期会标记 failed 并结束房间，不默默重复可能已经计费的调用。分析默认总超时 60 秒，租约额外保留 10 秒。正常关闭也会将进行中的分析降级结束。用户可以主动重试失败任务；并发重试合并为同一次任务，已成功的分析不会重新生成。

旧 FINISHED 房间继续显示普通统计，不批量追加 AI 调用。原 CALCULATING 房间启动时仍能恢复结算。

新增 `game_analyzing` 事件；其余 participant_joined、participant_finished、game_calculating、game_finished 等继续复用。

## API 和公开隐私边界

| 接口 | 权限与行为 |
| --- | --- |
| GET /api/rooms/:id/result | 本局匿名玩家 Bearer；统计、分析状态、角色、私有趣事与原始投票详情 |
| GET /api/rooms/:id/analysis | 本局玩家；读取持久化状态与内容，不发起模型请求 |
| POST /api/rooms/:id/analysis/retry | 本局玩家；只重试失败任务，重复请求幂等 |
| GET /api/rooms/:id/share | 公开聚合投影；无 choices、voter_id、个人 fun_fact 和 self_perception |
| POST /api/rooms/:id/remix | 已结束公开房间；AI 游戏复用原题生成新的后端私有草稿，不调用模型 |
| POST /api/rooms/:id/events | 限定事件类型和 UUID，重复事件不重复保存 |

公开分享不返回全部题目明细，只保留角色、部分高票标签、共识和分歧聚合分布。不能通过匿名调用玩家结果接口绕过：缺少本局凭证返回 401。

AI 游戏的同款预览和创建继续复用第二阶段的概要确认与 Game / Room 接口，题目仍在后端。经典题库的同款入口保留标题与模式，创建时从内置题库选题。正式题目仍仅在游戏开始后发送给玩家。

## 页面、图片与配置

结果页先显示本局标题、群体故事、每人动态角色和一句话描述，再显示名场面与真实统计。分析失败显示普通结果及玩家重试按钮，不无限等待。公开页省略私有趣事与明细，提供复制文案、结果链接与同款创建。

分享卡由浏览器本地 Canvas 生成竖版 PNG，内容只有标题、公开群体总结、昵称、角色和短句，不包含个人投票或自投趣事；无需海报服务或外部社交平台 API。

继续使用根目录原 AI 配置；新增可选 `AI_ANALYSIS_TIMEOUT_SECONDS=60`。模型用量由 provider 的 usage 读取，未提供时为 null。JSON 日志包含 room_id、人数、题数、版本、model、latency_ms、input/output_tokens、status、validation_failed、retry_count、error_code 和不含原始输入的校验原因。filtered_statement_count 与 filtered_statements 只记录移除句子的字段路径和固定原因码，不记录生成文案、完整事实、回答、匿名凭证或密钥。

## 验收

后端测试覆盖自投/他投事实、共识/零票、两人和六人、玩家身份与证据校验、错误数字、安全降级、超时、幂等重试、重启读取、租约中断、公开隐私和 SQLite 旧约束迁移。浏览器验收包含真实模型、四人完整游戏、结果刷新、复制文案、公开聚合结果、图片下载和创建同款。

2026-09-29 实际验收：66 项后端测试、4 项 Edge 浏览器测试通过，TypeScript / Vite 生产构建通过。真实 deepseek-flash 四人八题结果为 11 / 7 / 7 / 7 票，全票题为 4 / 4；一次整局分析约 7.9 秒，刷新读取同一份分析。分享卡 PNG 和桌面 / 手机截图保存在 `artifacts/stage3-*`。同款草稿和正式游戏与原题逐条一致，生成模型调用数不增加。

数量拦截修复验收：117 项后端测试通过，覆盖口语表达、明确人数 / 票数 / 比例、错误玩家与题目、两人自投平票、全票与唯一赢家、单句移除及隐私过滤。两个既有页面浏览器用例通过。原失败房间使用原 Facts 经真实 deepseek-flash 恢复，约 5.5 秒生成两个角色；手机浏览器验证复制文案、无横向溢出、刷新复用与公开隐私。原 16 条 Answer、Result 与 ResultFacts 的联合 SHA-256 在恢复前后完全一致，票数仍为 8 / 8。截图为 `artifacts/analysis-repaired-*`。

PostgreSQL / Redis 已提供实现与迁移，但本机尚未实机验收；当前运行环境为 SQLite 单进程。
