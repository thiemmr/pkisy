import { ArrowRight, LoaderCircle } from "lucide-react";
import type { Question, Room } from "./api";
import { Avatar } from "./Avatar";
import { useT } from "./i18n";

interface Props {
  room: Room;
  question: Question;
  busy: boolean;
  selected: string;
  submit: (selection: string) => Promise<void>;
}

function PlayerVoteQuestion({ room, question, busy, selected, submit }: Props) {
  const t = useT();
  return (
    <>
      <section className="question-heading">
        <span className="eyebrow">TRUST YOUR FIRST INSTINCT</span>
        <h1>{question.content}</h1>
        <p>{t("你脑海里第一个出现的是谁？")}</p>
      </section>
      <div className="answer-grid">
        {room.participants.map((p, i) => (
          <button
            className={`answer-option ${selected === p.id ? "selected" : ""}`}
            key={p.id}
            disabled={busy}
            aria-pressed={selected === p.id}
            onClick={() => void submit(p.id)}
          >
            <Avatar
              name={p.nickname}
              index={i}
              src={p.avatar_url}
              account
              large
              picked={selected === p.id}
            />
            <span>
              {p.nickname}
              {p.id === room.me?.id && <small>{t("你")}</small>}
            </span>
            {selected === p.id ? (
              <LoaderCircle className="spin" size={20} />
            ) : (
              <ArrowRight className="option-arrow" size={18} />
            )}
          </button>
        ))}
      </div>
      <p className="under-note">{t("点击即提交 · 可以选择自己 · 匿名投票")}</p>
    </>
  );
}
function ChoiceQuestion({
  question,
  busy,
  selected,
  submit,
  caption,
}: Props & { caption?: string }) {
  const t = useT();
  return (
    <>
      <section className="question-heading">
        <span className="eyebrow">GO WITH YOUR INSTINCT</span>
        {caption && <p className="choice-caption">{caption}</p>}
        <h1>{question.content}</h1>
        <p>{t("选一个最接近的答案就好。")}</p>
      </section>
      <div className="answer-grid choice-grid">
        {question.options.map((o) => (
          <button
            className={`answer-option choice-option ${selected === o.id ? "selected" : ""}`}
            key={o.id}
            disabled={busy}
            aria-pressed={selected === o.id}
            onClick={() => void submit(o.id)}
          >
            <span className="option-letter">{o.id}</span>
            <span>{o.text}</span>
            {selected === o.id ? (
              <LoaderCircle className="spin" size={20} />
            ) : (
              <ArrowRight className="option-arrow" size={18} />
            )}
          </button>
        ))}
      </div>
      <p className="under-note">{t("点击即提交 · 选择最接近你的答案")}</p>
    </>
  );
}
function SelfChoiceQuestion(props: Props) {
  const t = useT();
  return <ChoiceQuestion {...props} caption={t("关于你自己：")} />;
}
function GuessChoiceQuestion(props: Props) {
  const t = useT();
  const other = props.room.participants.find((p) => p.id !== props.room.me?.id);
  return (
    <ChoiceQuestion
      {...props}
      caption={`${t("你觉得")} ${other?.nickname || t("对方")} ${t("会怎么选？")}`}
    />
  );
}
const renderers = {
  player_vote: PlayerVoteQuestion,
  single_choice: ChoiceQuestion,
  scenario_choice: ChoiceQuestion,
  self_choice: SelfChoiceQuestion,
  guess_choice: GuessChoiceQuestion,
};
export function QuestionRenderer(props: Props) {
  const Renderer = renderers[props.question.type];
  return <Renderer {...props} />;
}
