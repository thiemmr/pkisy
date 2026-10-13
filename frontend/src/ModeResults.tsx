import type { AIAnalysis, KnowsMeResultData, RoleTestResultData } from "./api";
import { useT } from "./i18n";
import { Avatar } from "./Avatar";
import { CATEGORY_LABELS } from "./modeLabels";

function AIPlayer({
  analysis,
  pid,
}: {
  analysis: AIAnalysis | null;
  pid: string;
}) {
  const t = useT();
  const role = analysis?.participant_results.find(
    (p) => p.participant_id === pid,
  );
  return role ? (
    <div className="ai-role">
      <span className="eyebrow">{t("本局娱乐角色")}</span>
      <h2>{role.role_name}</h2>
      <strong>{role.role_tagline}</strong>
      <p>{role.summary}</p>
      <ul>
        {role.highlights.map((h, i) => (
          <li key={i}>{h}</li>
        ))}
      </ul>
    </div>
  ) : null;
}
function AIGroup({
  analysis,
  fallback,
}: {
  analysis: AIAnalysis | null;
  fallback: string;
}) {
  const t = useT();
  return (
    <section className="summary-banner">
      <div>
        <span>{t("这一局的故事")}</span>
        <h2>{analysis?.group_summary.headline || fallback}</h2>
        <p>
          {analysis?.group_summary.description ||
            t("结果来自你们本局的选择，下一次聊天从这里开始。")}
        </p>
      </div>
    </section>
  );
}
function Findings({ analysis }: { analysis: AIAnalysis | null }) {
  const t = useT();
  return analysis ? (
    <section className="ai-findings">
      <div className="section-heading">
        <h2>{t("这一局的小发现")}</h2>
      </div>
      <div className="finding-grid">
        {analysis.interesting_findings.map((f, i) => (
          <article className="panel finding-card" key={i}>
            <h3>{f.title}</h3>
            <p>{f.description}</p>
          </article>
        ))}
      </div>
      <p className="under-note">
        {t("娱乐解说来自本局选择，朋友的故事远不止这一面。")}
      </p>
    </section>
  ) : null;
}
export function KnowsMeResult({ result }: { result: KnowsMeResultData }) {
  const t = useT();
  const category = (c: string) => t(CATEGORY_LABELS[c] || c);
  const analysis = result.analysis.data;
  return (
    <>
      <AIGroup
        analysis={analysis}
        fallback={t("了解是双向的，各有各的小默契")}
      />
      <div className="section-heading result-section-heading">
        <h2>{t("谁更了解谁？")}</h2>
        <span>{t("分别统计你们对彼此的了解")}</span>
      </div>
      <div className="result-cards count-2">
        {result.participants.map((p, i) => (
          <article className="panel result-card" key={p.participant_id}>
            <div className="result-person">
              <Avatar name={p.nickname} index={i} />
              <h3>{p.nickname}</h3>
            </div>
            <p>
              {t("你了解")} {p.subject_nickname}
            </p>
            <div className="knowledge-score">
              <strong>{p.knowledge_of_other.correct}</strong>
              <span>
                {" "}
                / {p.knowledge_of_other.total} {t("题")}
              </span>
            </div>
            {p.knowledge_of_other.correct === 0 ? (
              <p>{t("这局还没猜中，可以从感兴趣的领域聊起。")}</p>
            ) : p.knowledge_of_other.correct === p.knowledge_of_other.total ? (
              <p>{t("这次每道题都猜中了，各领域都有默契。")}</p>
            ) : p.weakest_categories.join() === p.best_categories.join() ? (
              <p>{t("各领域正确率相同，具体结果见下方。")}</p>
            ) : (
              <>
                <p>
                  {t("相对最熟悉：")}
                  {p.best_categories.map(category).join("、")}
                </p>
                <p>
                  {t("可以再聊聊：")}
                  {p.weakest_categories.map(category).join("、")}
                </p>
              </>
            )}
            <AIPlayer analysis={analysis} pid={p.participant_id} />
          </article>
        ))}
      </div>
      <section className="panel mode-panel">
        <h2>{t("彼此了解的领域")}</h2>
        {result.categories.map((c) => (
          <div className="knowledge-category" key={c.category}>
            <h3>{category(c.category)}</h3>
            {c.directions.map((d) => (
              <div key={d.participant_id}>
                <span>
                  {d.nickname} → {d.subject_nickname}
                </span>
                <strong>
                  {d.correct} / {d.total}
                </strong>
              </div>
            ))}
          </div>
        ))}
      </section>
      <div className="insights-grid">
        <section className="panel mode-panel">
          <h2>{t("双方都猜对的时刻")}</h2>
          {result.mutual_matches.length ? (
            <ul>
              {result.mutual_matches.map((q) => (
                <li key={q.question_id}>{q.content}</li>
              ))}
            </ul>
          ) : (
            <p>{t("这局暂时没有双方同时猜对的题目。")}</p>
          )}
        </section>
        <section className="panel mode-panel">
          <h2>{t("最意外的认知差异")}</h2>
          {result.largest_gaps.length ? (
            result.largest_gaps.map((c) => (
              <div key={c.category}>
                <h3>{category(c.category)}</h3>
                {c.directions.map((d) => (
                  <p key={d.participant_id}>
                    {d.nickname}
                    {t("了解")}
                    {d.subject_nickname}：{d.correct} / {d.total}
                  </p>
                ))}
              </div>
            ))
          ) : (
            <p>{t("各领域的了解程度相同，没有单向差距。")}</p>
          )}
          <h3>{t("双方都猜错的题目")}</h3>
          {result.mutual_misses.length ? (
            <ul>
              {result.mutual_misses.map((q) => (
                <li key={q.question_id}>{q.content}</li>
              ))}
            </ul>
          ) : (
            <p>{t("这局没有双方同时猜错的题目。")}</p>
          )}
        </section>
      </div>
      <Findings analysis={analysis} />
      {!result.public_view && (
        <section className="all-results">
          <div className="section-heading">
            <h2>{t("答案揭晓，开始聊天")}</h2>
            <span>{t("仅本局玩家可见具体选项")}</span>
          </div>
          {result.questions.map((q) => (
            <details className="panel question-detail" key={q.question_id}>
              <summary>
                <span>{q.content}</span>
                <span>
                  {q.correct_count} {t("人猜对")}
                </span>
              </summary>
              <div className="answer-comparisons">
                {q.comparisons.map((c) => (
                  <div key={c.participant_id}>
                    <strong>
                      {c.nickname}
                      {t("猜")}
                      {c.subject_nickname} ·{" "}
                      {t(c.correct ? "猜对了" : "这次没猜中")}
                    </strong>
                    <p>
                      {t("猜测：")}
                      {c.guessed_option}
                    </p>
                    <p>
                      {t("真实答案：")}
                      {c.actual_option}
                    </p>
                  </div>
                ))}
              </div>
            </details>
          ))}
        </section>
      )}
    </>
  );
}

export function RoleTestResult({ result }: { result: RoleTestResultData }) {
  const t = useT();
  const analysis = result.analysis.data,
    names = Object.fromEntries(
      result.dimension_definitions.map((d) => [d.id, d.name]),
    );
  const group = result.group_patterns;
  return (
    <>
      <AIGroup
        analysis={analysis}
        fallback={t("不同选择，组成你们的主题团队")}
      />
      <div className="section-heading result-section-heading">
        <h2>{t("你们的主题角色")}</h2>
        <span>{t("特征由本局选择计算，角色由 AI 解说")}</span>
      </div>
      <div className={`result-cards count-${result.participants.length}`}>
        {result.participants.map((p, i) => (
          <article className="panel result-card" key={p.participant_id}>
            <div className="result-person">
              <Avatar name={p.nickname} index={i} />
              <h3>{p.nickname}</h3>
            </div>
            <AIPlayer analysis={analysis} pid={p.participant_id} />
            {!analysis && (
              <div className="ai-role">
                <h2>
                  {p.top_dimensions.map((d) => names[d]).join(" · ")}
                  {t("型玩家")}
                </h2>
                <p>
                  {t("你的本局特征已揭晓，AI 角色解说准备中或暂时不可用。")}
                </p>
              </div>
            )}
            <p className="card-label">
              {t("本局相对突出：")}
              {p.top_dimensions.map((d) => names[d]).join("、")}
            </p>
            <div className="dimension-bars">
              {result.dimension_definitions.map((d) => (
                <div className="dimension-row" key={d.id}>
                  <div>
                    <span>{d.name}</span>
                    <strong>
                      {p.dimensions[d.id]} <small>/ 100</small>
                    </strong>
                  </div>
                  <div className="vote-track">
                    <span
                      className={
                        p.top_dimensions.includes(d.id) ? "winning" : ""
                      }
                      style={{ width: `${p.dimensions[d.id]}%` }}
                    />
                  </div>
                  <small>
                    {t("本组第")} {p.relative_ranks[d.id]}
                    {t("（同分并列）")}
                  </small>
                </div>
              ))}
            </div>
            <details className="score-explanation">
              <summary>{t("看看分数怎么计算")}</summary>
              <p>
                {t(
                  "按本局此维度可达到的最低和最高总分标准化至 0～100，仅描述本局选择。",
                )}
              </p>
              {result.dimension_definitions.map((d) => (
                <p key={d.id}>
                  {d.name}
                  {t("：原始分")} {p.raw_dimensions[d.id]}
                  {t("，本局范围")} {result.dimension_ranges[d.id].min}～
                  {result.dimension_ranges[d.id].max}
                </p>
              ))}
            </details>
          </article>
        ))}
      </div>
      <section className="panel mode-panel">
        <h2>{t("整个团队的组合特点")}</h2>
        <p>
          {t("本组相对突出：")}
          {group.highest_group_dimensions.map((d) => names[d]).join("、")}
        </p>
        <p>
          {t("相对较低：")}
          {group.lowest_group_dimensions.map((d) => names[d]).join("、")}
        </p>
        {group.similar_profiles && (
          <p className="info-note">
            {t("大家的维度分数相同，这一局体现了相似的选择风格。")}
          </p>
        )}
        <div className="dimension-bars">
          {result.dimension_definitions.map((d) => (
            <div className="dimension-row" key={d.id}>
              <div>
                <span>
                  {d.name} {t("· 团队平均")}
                </span>
                <strong>{group.averages[d.id]} / 100</strong>
              </div>
              <div className="vote-track">
                <span style={{ width: `${group.averages[d.id]}%` }} />
              </div>
            </div>
          ))}
        </div>
      </section>
      <Findings analysis={analysis} />
    </>
  );
}
