import { ChevronDown, Heart, Sparkles, Users } from "lucide-react";
import { Avatar } from "./Avatar";
import type { MostLikelyResultData, QuestionResult } from "./api";
import { useT } from "./i18n";
function Votes({ question }: { question: QuestionResult }) {
  const t = useT();
  return (
    <div className="vote-bars">
      {question.counts.map((c) => (
        <div className="vote-row" key={c.participant_id}>
          <span>{c.nickname}</span>
          <div className="vote-track">
            <span
              className={
                question.winner_ids.includes(c.participant_id) ? "winning" : ""
              }
              style={{ width: `${(c.votes / question.total_votes) * 100}%` }}
            />
          </div>
          <strong>
            {c.votes}
            <small> {t("票")}</small>
          </strong>
        </div>
      ))}
    </div>
  );
}

export function MostLikelyResult({ result }: { result: MostLikelyResultData }) {
  const t = useT();
  const analysis = result.analysis.data,
    publicView = result.public_view;
  const consensus = result.highest_consensus,
    disagreement = result.biggest_disagreement;
  return (
    <>
      <section className="summary-banner">
        <span className="summary-icon">
          <Sparkles size={24} />
        </span>
        <div>
          <span>{t(analysis ? "这一局的朋友故事" : "这一局的默契焦点")}</span>
          <h2>
            {analysis?.group_summary.headline ||
              result.summary_names.join("、")}
          </h2>
          <p>
            {analysis?.group_summary.description ||
              `${t("在共识最高的问题里，")}${result.summary_names.join("、")}${t("最常被大家一起选中。")}`}
          </p>
        </div>
        <span className="summary-stamp">
          FRIENDS
          <br />
          HAVE SPOKEN ↗
        </span>
      </section>
      <div className="section-heading result-section-heading">
        <h2>{t("每个人，都有自己的高光")}</h2>
        <span>{t("这次，你收到了怎样的朋友印象？")}</span>
      </div>
      <div className={`result-cards count-${result.participants.length}`}>
        {result.participants.map((p, i) => {
          const role = analysis?.participant_results.find(
            (r) => r.participant_id === p.participant_id,
          );
          return (
            <article
              className={`panel result-card ${role ? "has-role" : ""}`}
              key={p.participant_id}
            >
              <div className="result-person">
                <Avatar
                  name={p.nickname}
                  index={i}
                  picked={consensus.winner_ids.includes(p.participant_id)}
                />
                <h3>{p.nickname}</h3>
              </div>
              {role && (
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
              )}
              <div className="total-votes">
                <strong>{p.total_votes}</strong>
                <span>{t("票朋友印象")}</span>
              </div>
              <span className="card-label">{t("最突出的标签")}</span>
              {p.tags.length ? (
                <ul className="tag-list">
                  {p.tags.map((tag) => (
                    <li key={tag.content}>
                      <span>{tag.content.replace(/[？?]$/, "")}</span>
                      <small>
                        {tag.votes} {t("票")}
                      </small>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="no-votes">
                  {t("这一局还没被选中，")}
                  <br />
                  {t("你的另一面留给下一次发现。")}
                </p>
              )}
              {p.won_questions.length > 0 && (
                <details className="won-details">
                  <summary>
                    {t("领衔")} {p.won_questions.length} {t("道题（含并列）")}
                    <ChevronDown size={13} />
                  </summary>
                  <ul>
                    {p.won_questions.map((q) => (
                      <li key={q}>{q}</li>
                    ))}
                  </ul>
                </details>
              )}
            </article>
          );
        })}
      </div>
      {analysis && (
        <section className="ai-findings">
          <div className="section-heading">
            <h2>{t("这一局的名场面")}</h2>
            <span>{t("从真实投票里找到的小故事")}</span>
          </div>
          <div className="finding-grid">
            {analysis.interesting_findings
              .filter((f) => f.type !== "self_perception")
              .map((f, i) => (
                <article className="panel finding-card" key={i}>
                  <span>
                    {
                      (
                        {
                          consensus: t("共识时刻"),
                          disagreement: t("各有想法"),
                          self_perception: t("自我认知小反差"),
                          surprise: t("意外亮点"),
                          group_pattern: t("朋友局观察"),
                        } as Record<string, string>
                      )[f.type]
                    }
                  </span>
                  <h3>{f.title}</h3>
                  <p>{f.description}</p>
                </article>
              ))}
          </div>
          <p className="under-note">
            {t("娱乐解说来自本局投票，朋友的故事远不止这一面。")}
          </p>
        </section>
      )}
      <div className="section-heading result-section-heading">
        <h2>{t("真实投票，原样保留")}</h2>
        <span>{t("票数由系统计算")}</span>
      </div>
      <div className="insights-grid">
        <section className="panel insight consensus">
          <span className="insight-label">
            <Heart size={15} /> {t("这题，我们超有默契")}
          </span>
          <h2>{consensus.content}</h2>
          <div className="consensus-number">
            <strong>
              {consensus.max_votes}
              <small> / {consensus.total_votes}</small>
            </strong>
            <span>
              {t("人选择了")} {consensus.winner_names.join("、")}
              {consensus.winner_names.length > 1 ? t("（并列）") : ""}
            </span>
          </div>
          <Votes question={consensus} />
          {result.highest_consensus_ties.length > 1 && (
            <p className="under-note">
              {t("共")} {result.highest_consensus_ties.length}{" "}
              {t("题并列最高共识")}
            </p>
          )}
        </section>
        <section className="panel insight disagreement">
          <span className="insight-label">
            <Users size={15} /> {t("这题，各有各的想法")}
          </span>
          <h2>{disagreement.content}</h2>
          <p className="insight-description">
            {disagreement.entropy === 0
              ? t("这局每题都达成了完全共识。")
              : t("选择越分散，说明每个人心里都有不同答案。")}
          </p>
          <Votes question={disagreement} />
          {result.biggest_disagreement_ties.length > 1 && (
            <p className="under-note">
              {t("共")} {result.biggest_disagreement_ties.length}{" "}
              {t("题并列最大分歧")}
            </p>
          )}
        </section>
      </div>
      {!publicView && (
        <section className="all-results">
          <div className="section-heading">
            <h2>{t("每一道题，都有故事")}</h2>
            <span>{t("完整投票结果")}</span>
          </div>
          {result.questions.map((q, i) => (
            <details className="question-detail panel" key={q.question_id}>
              <summary>
                <span className="question-number">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span>{q.content}</span>
                <span className="detail-winner">
                  {q.winner_names.join("、")}
                  {q.winner_names.length > 1 ? t(" · 并列") : ""}
                </span>
                <ChevronDown size={18} />
              </summary>
              <Votes question={q} />
            </details>
          ))}
        </section>
      )}
    </>
  );
}
