# 第四阶段：三个玩法，共用一个多人引擎

## 源码检查与改造位置

前三阶段实际使用 FastAPI、SQLAlchemy、React/TypeScript/Vite；本地是 SQLite，部署可使用 PostgreSQL 和 Redis。
旧 Game 已有 AI 来源、主题、关系、氛围和创建凭证；Question 只有 content/order；Answer 只接受 voter/target；Room 已有 ANALYZING 和 version。
实际流程为：私有草稿 → 确认保存原题 → 创建房间 → 加入/开始 → 顺序提交 → 确定性统计与事实 → 持久化 AI 工作 → 结果和分享。
本阶段抽离了 service 的投票校验/人数/完成判断，AI Designer 的单模式 Schema，统计事实与分析版本，以及前端固定投票 UI。

## 目录

```text
backend/app/
  service.py                 公共房间引擎：身份、事务、房间状态、提交、结算持久化
  game_modes/
    __init__.py              GameModeRegistry
    base.py                  GameContext、GameModeHandler、顺序与幂等提交
    most_likely.py            投票规则，复用旧统计和事实
    knows_me.py               双人阶段、答案比较、定向了解程度
    role_test.py              动态维度累加、标准化、排名
    facts.py                 新模式的独立事实模型
  ai/
    schemas.py               三种严格生成模型与判别联合
    router.py                明确意图直接路由，歧义时使用轻量模型路由
    designer.py              模式专用 Schema/Prompt，错误修复最多一次
    analyst.py               根据 Handler 选择分析 Schema 与 Prompt
    mode_analysis.py         新模式身份/证据/安全校验
    prompts/
      game_designer/{router,most_likely,knows_me,role_test}_v1.py
      result_analyst/{most_likely,knows_me,role_test}_v1.py
  analysis_jobs.py            共用持久化工作、租约、恢复、显式失败重试
  results.py                  成员/公开结果投影
  migrations.py              自动幂等迁移
frontend/src/
  App.tsx                    公共页面、房间与答题流程
  QuestionRenderer.tsx       按 Question.type 选择组件
  ResultRenderer.tsx         按 game_mode 选择组件
  MostLikelyResult.tsx        旧投票结果
  ModeResults.tsx            双人了解程度、角色维度与团队结果
  modeLabels.ts              玩法名称、类别名称、分享卡摘要
backend/tests/test_multi_modes.py
frontend/tests/multi-modes.spec.ts
```

## Handler 与 Registry

Registry 注册 most_likely、knows_me、role_test。Controller 只处理房间和身份，不分支判断模式。
每个 Handler 实现：validate_game、validate_answer、submit_answer、is_participant_complete、is_game_complete、calculate_result、build_result_facts。
共用的提交实现保证事务内顺序、答案不可修改、同答案幂等重试；Handler 额外负责 player_limits、advance_phase、question_projection、public_result、analysis_version、analysis_schema、analyst_prompt。
GameContext 在一次事务中加载游戏、名单、题目和答案；SQLite 使用 BEGIN IMMEDIATE，PostgreSQL 使用房间行锁。

## 数据结构与迁移

Game 新增 config JSON。当前配置为空时支持 2～20 人；新 AI 投票和角色游戏默认最多 20 人；已有游戏显式设置的较小人数上限保留。双人了解模式固定 2 人。三种模式题数上限均为 20，默认 8；投票模式最少 6 题，另两种模式最少 8 题。生成与结果解说 Schema 同步支持上限。
Question 新增 type、category、options JSON、config JSON、created_at。
Answer 新增 participant_id、subject_participant_id、selected_option_id、value_json、answer_type；target_participant_id 改为可空。
旧 voter_participant_id 在迁移中保留值并改名为 participant_id，ORM 提供同名兼容别名，旧投票统计与自投分析继续使用。
唯一键为 `(room_id,question_id,participant_id,answer_type)`，双人模式的 self_choice 和 guess_choice 可以同时保存。
Room 新增可空 mode_phase；旧已开始游戏回填 ANSWERING。旧 Question 回填 player_vote，旧 Answer 回填 player_vote。
SQLite 原子重建 answers，旧 rooms 状态迁移也保留；迁移后检查外键，失败回滚。PostgreSQL 使用 ALTER 和迁移锁。
已保存的历史 Result、ResultFacts、ResultAnalysis 不重算、不调用模型。
完整 PostgreSQL Schema 见 schema.sql；升级 SQL 见 backend/migrations/005_multi_game_modes.sql。

## 状态和答案流程

公共状态：`WAITING → PLAYING → CALCULATING → ANALYZING → FINISHED`，所有切换由后端控制。

most_likely/role_test 使用 ANSWERING，所有人完成后结算。
knows_me 使用 `SELF_ANSWER → GUESS_OTHER`：

1. 必须恰好两人才能开始。题库只保存一套，不在第二阶段重复生成题目。
2. 每人提交 self_choice，subject=本人；完成者等待另一人。
3. 两人真实答案都完成后，Handler 统一切换 GUESS_OTHER、重置阶段完成状态并广播 mode_phase_changed。
4. 每人提交 guess_choice，subject=另一人；旧真实答案不进入当前阶段 snapshot。
5. 双方完成猜测后才比较、统计和揭晓；之前 result/share 都返回 409。

客户端按阶段收到 self_choice 或 guess_choice 的题目投影，接口必须明确提交 answer_type。
重试旧 self_choice 不会被误记成 guess_choice。提交身份由 bearer 凭证确定，不能通过 body 冒充其他玩家。

## 确定性结算

投票模式继续使用旧分布、总票数、并列、共识和分歧算法。
双人模式直接比较猜测选项与对象的真实选项：分别保存 A→B/B→A 的 correct/total/ratio，以及每类统计、最好/最弱类别（含并列）、双方猜对/猜错/单方猜对的题目、方向正确率差距最大的类别（含并列）。
只有本局认证参与者可以看揭晓后的真实选项和具体猜测；公开分享只展示聚合统计。

角色模式：本局 config.dimensions 是 3～6 个动态定义，数据库没有固定维度列。
选项存储为 `config.scores: {dimension_id: integer}`；每个分值 0～3，未涉及的维度为 0。
后端对每个维度求各题最低/最高分之和 lo/hi，再计算 `100 * (raw - lo) / (hi - lo)`，保留两位小数。
生成校验拒绝 hi=lo 的固定维度，避免除零和不可区分问卷。
个人 top/lowest 取标准化分数最大/最小者（含并列）；组内名次为 `1 + 严格高于自己的人数`；团队平均、相对最高/最低维度和完全相同画像由后端计算。
AI 不写入、不改变任何分数。不同题量比较使用本局可达范围，不把题目分数当现实能力。

## Structured Output 和 Prompt

MostLikelyGenerationResult、KnowsMeGenerationResult、RoleTestGenerationResult 使用不同 config 和题型，组成以 game_mode 判别的联合。
生成请求使用已选择模式的原生 JSON Schema。没有宽松 JSON/Markdown 回退。
为兼容严格结构化接口，AI 输出的 scores 使用 `{dimension_id,score}` 条目列表，确认时转成持久化映射；每个维度仍由本局动态定义。
校验数量、顺序、重复题目、选项编号和内容唯一、类别覆盖（双人至少三类）、维度唯一、合法分值引用和基础内容安全；不通过时最多再生成一次。
清楚的“谁最…”/“谁更了解谁”/“分别是什么角色”直接路由；默契/匹配/分工等歧义目标才调用一个短 Schema 的 AI Router。
三种生成 Prompt 分开。most_likely 继续使用旧 result-analyst-v1；新分析版本为 knows_me_result_analyst_v1、role_test_result_analyst_v1。
双人分析不读取具体选项，不诊断关系、建议分手或判断婚姻。角色分析依据主题、真实分数和排名；相似时允许相似角色，不能为去重虚构差异。
新模式的精确统计由后台 evidence/highlights 和面板展示，AI 文案负责定性娱乐解说，出现自由统计句时局部过滤，不让数字文案覆盖实际分数。旧投票模式的定量事实校验保持原样。

## API 与隐私

复用现有 API 和页面，不新增业务页面：

| API | 本阶段变化 |
| --- | --- |
| POST /api/ai/games/generate | 自动路由，返回模式概要和草稿凭证 |
| GET /api/ai/games/drafts/:id | 仍只有概要，包含玩法说明和支持人数 |
| POST /api/games | 保存原草稿中的题型、选项、配置，完全不调用 AI |
| POST /api/rooms / GET /api/rooms/:id | 人数由 Handler 控制；新增 mode_phase/gameplay/阶段完成信息 |
| POST /api/rooms/:id/answers | question_id + answer_type + target 或 selected_option_id；subject 由后端推导并校验 |
| GET /api/rooms/:id/result | 认证本局成员，返回对应模式的完整结算 |
| GET /api/rooms/:id/share | 公开聚合结果，不含个人选项或投票 |
| POST /api/rooms/:id/remix | 复用原题及隐藏配置，生成新私有草稿，不调用模型 |
| POST /api/rooms/:id/analysis/retry | 仅本局成员显式重试失败分析，不重算游戏 |

WebSocket 保留 participant_joined/left、game_started、answer_submitted、participant_finished、game_calculating/analyzing/finished，增加 participant_phase_finished 和 mode_phase_changed；真实答案轮完成只触发阶段完成，猜测轮完成才触发 participant_finished。
WS 始终公开投影，不传个人答案；前端收到事件后用自己的凭证获取 snapshot。
两个新模式的公开房间 snapshot 不返回题目；认证答题 snapshot 仅包含选项 id/text，绝不返回 Game.config、Question.config 或 Option.config。
确认概要接口不返回完整题目、选项或维度。不存在把秘密先传到浏览器再隐藏的做法。
AI 失败仍进入 FINISHED，结果可看可分享；刷新和分享不触发模型；显式重试保留原确定性结算。

## 页面

首页可输入三个目标示例；确认页显示标题、简介、模式/玩法、题量、人数和氛围。
房间复用等待、邀请、成员和开始。答题组件注册 player_vote、self_choice、guess_choice、single_choice、scenario_choice。
双人结果显示双方定向分数、类别、共同猜对/猜错、最大差距和成员专用答案揭晓。
角色结果显示角色/Tagline/解说、动态维度条、原始分与标准化解释、并列排名和团队组合。
分享链接、分享卡和创建同款复用共用组件，根据模式使用对应摘要。

## 验证

运行后端测试：`.\.venv\Scripts\python.exe -m pytest -q`。
前端构建：`cd frontend; npm run build`。
基础浏览器回归：`$env:PLAYWRIGHT_CHANNEL='msedge'; npx playwright test tests/designer.spec.ts tests/game.spec.ts`。
实际模型验收（每模式一次生成和一次分析，会使用配置的 API）：`$env:RUN_LIVE_AI_TESTS='1'; npx playwright test tests/multi-modes.spec.ts`。
新后端测试包括路由、严格 Schema、双人门禁/隐私/正确率/类别、并发阶段切换、重复请求、角色累加/标准化/排名/相同画像、人数上限、两模式分析失败与重试、同款原题复用及旧答案迁移。

未新增账号、支付、社区、后台、市场或更多模式。PostgreSQL/Redis 的部署路径保留，当前本机验收使用 SQLite 和单进程 WebSocket。

## 本机验收记录（2026-09-30）

- 后端 149 项测试通过；新模块 Ruff 检查通过；TypeScript/Vite 构建通过。
- 真实 DeepSeek：三个模式均完成生成、独立玩家加入、答题、后端统计、AI 解说、公开分享和创建同款；每局生成接口只调用一次，确认和同款不再次生成。
- Edge 浏览器：三个真实模式流程通过；旧四人游戏流程和两项生成页恢复测试通过，共六个流程。
- 手机视口 390×844：首页、双人结果、角色结果和三模式分享均无横向溢出，截图保存到 artifacts/stage4-*。
- 迁移前备份：backend/backups/pre-stage4-20260930-001527.db。迁移后原 512 条答案、18 份结果、9 份事实、9 份分析按旧字段校验哈希一致，外键有效。

验收局公开结果（仅本地服务运行时有效）：

- [谁最可能](http://localhost:8000/share/52a2c2d7-8fc1-4f09-8346-d655f6bc6160)
- [谁更了解谁](http://localhost:8000/share/4c1cd0c7-2430-469d-9f4c-8e87c64c133b)
- [主题角色测试](http://localhost:8000/share/841c68d4-7550-4c57-846c-b4b470a84e8d)

角色测试初次浏览器脚本过早将评分占位卡视为 AI 完成；等待真实解说亮点后重跑通过，服务当次分析也正常完成。后端测试只使用临时数据库；浏览器验收局保留在本地数据库。
