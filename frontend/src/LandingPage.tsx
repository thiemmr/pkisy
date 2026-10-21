import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  ArrowDown,
  ArrowUpRight,
  Plus,
  RotateCw,
  Sparkles,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useLanguage } from "./i18n";
import { GameModeCards, type CatalogMode } from "./GameModes";
import { usePlatformText } from "./platformContent";
import { useLandingContent } from "./landingContent";
import { CharacterFace } from "./Avatar";
import { HomeSeo } from "./HomeSeo";
import "./landing.css";
import "./landingRefined.css";

function DemoAvatar({
  index = 0,
  hop = false,
}: {
  index?: number;
  hop?: boolean;
}) {
  return (
    <span
      className={`pk-avatar pk-avatar-${index} brand-character${hop ? " pk-pop" : ""}`}
      aria-hidden="true"
    >
      <CharacterFace index={index} />
    </span>
  );
}

function DemoCard({ mode }: { mode: CatalogMode }) {
  const { language } = useLanguage();
  const content = useLandingContent();
  const c = content.text;
  const [questionIndex, setQuestionIndex] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const effectSequence = useRef(0);
  const [effect, setEffect] = useState<{ id: number; player: number } | null>(
    null,
  );
  useEffect(() => {
    if (!effect) return;
    const timeout = window.setTimeout(() => setEffect(null), 700);
    return () => window.clearTimeout(timeout);
  }, [effect]);
  const name = mode.names[language] || mode.names.en || mode.id;
  const isVote = mode.id === "most_likely";
  const isKnow = mode.id === "knows_me";
  const isRole = mode.id === "role_test";
  // New catalog entries stay visible even before a homepage demo is supplied.
  if (!isVote && !isKnow && !isRole)
    return (
      <article className="pk-game-card game-mode-card" data-mode={mode.id}>
        <h3>{name}</h3>
        <p>{mode.descriptions[language] || mode.descriptions.en}</p>
      </article>
    );
  const questions = isVote
    ? content.vote
    : isKnow
      ? content.know
      : content.role;
  const question = questions[questionIndex];
  const names = [c("alex"), c("sam"), c("riley")];
  const options = isVote
    ? names
    : isKnow
      ? content.know[questionIndex].options
      : content.role[questionIndex].options;
  let feedback = c(isVote ? "voteHint" : isKnow ? "knowHint" : "roleHint");
  if (selected !== null) {
    if (isVote)
      feedback = `${names[selected]}: “${content.vote[questionIndex].replies[selected]}”`;
    else if (isKnow) {
      const q = content.know[questionIndex];
      feedback = `${q.options[q.answer]}. ${q.replies[selected]}`;
    } else
      feedback = content.role[questionIndex].results[selected];
  }
  return (
    <article
      className={`pk-game-card game-mode-card pk-${mode.id}`}
      data-mode={mode.id}
    >
      {effect && (
        <div key={effect.id} className="pk-confetti" aria-hidden="true">
          {Array.from({ length: 12 }, (_, index) => (
            <i
              key={index}
              style={
                {
                  "--x": `${Math.cos((index * Math.PI) / 6) * (55 + index * 5)}px`,
                  "--y": `${Math.sin((index * Math.PI) / 6) * 65 - 34}px`,
                  "--r": `${index * 53}deg`,
                  "--c": ["#ffca41", "#ed80ac", "#6b93ed", "#8bb990"][
                    index % 4
                  ],
                } as CSSProperties
              }
            />
          ))}
        </div>
      )}
      <div className="pk-card-top">
        <h3>
          <span className="pk-type-dot" aria-hidden="true" />
          {name}
        </h3>
      </div>
      <p className="pk-mode-description">
        {mode.descriptions[language] || mode.descriptions.en}
      </p>
      <h4 className="pk-question" id={`demo-question-${mode.id}`}>
        {question.question}
      </h4>
      <div
        className={
          isVote ? "pk-players" : isKnow ? "pk-choices" : "pk-role-choices"
        }
        role="group"
        aria-labelledby={`demo-question-${mode.id}`}
      >
        {options.map((option, index) => (
          <button
            key={index}
            type="button"
            className={
              isVote ? "pk-player" : isKnow ? "pk-choice" : "pk-role-choice"
            }
            aria-pressed={selected === index}
            onClick={() => {
              setSelected(index);
              const celebrate =
                isVote ||
                isRole ||
                index === content.know[questionIndex].answer;
              setEffect(
                celebrate &&
                  !window.matchMedia("(prefers-reduced-motion: reduce)").matches
                  ? { id: ++effectSequence.current, player: index }
                  : null,
              );
            }}
          >
            {isVote && (
              <DemoAvatar
                index={index}
                key={effect?.player === index ? effect.id : "rest"}
                hop={effect?.player === index}
              />
            )}
            <span>{option}</span>
            {isRole && <ArrowUpRight size={15} aria-hidden="true" />}
          </button>
        ))}
      </div>
      <p
        className="pk-demo-result"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {feedback}
      </p>
      <div className="pk-card-bottom">
        <span>
          {c(isVote ? "voteCaption" : isKnow ? "knowCaption" : "roleCaption")}
        </span>
        <button
          type="button"
          className="pk-next"
          onClick={() => {
            setQuestionIndex((questionIndex + 1) % questions.length);
            setSelected(null);
            setEffect(null);
          }}
        >
          {c("next")}
          <RotateCw size={13} aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}

export function LandingPage() {
  const t = usePlatformText();
  const { text: c } = useLandingContent();
  return (
    <div className="landing-page refined-home">
      <HomeSeo />
      <section className="pk-hero landing-hero" aria-labelledby="pk-home-title">
        <div className="pk-sticker" aria-hidden="true">
          “{c("sticker")}”<ArrowUpRight size={22} />
        </div>
        <div className="pk-stamp" aria-hidden="true">
          <span className="pk-stamp-face" />
          <span>GOOD COMPANY</span>
        </div>
        <p className="pk-eyebrow">ONE IDEA. MANY WAYS TO PLAY.</p>
        <h1 id="pk-home-title">
          <span className="pk-brain">{c("idea")}</span>
          <br />
          <span className="pk-highlight">{c("fun")}</span>
        </h1>
        <p className="pk-subtitle">{c("subtitle")}</p>
        <div className="pk-hero-actions landing-actions">
          <Link className="button primary pk-cta" to="/app">
            {t("Start Playing")}
            <ArrowUpRight size={20} />
          </Link>
          <a className="pk-quiet-link" href="#how-it-works">
            {t("See how it works")}
            <ArrowDown size={16} />
          </a>
        </div>
        <p className="pk-idea-note">{c("note")}</p>
      </section>
      <section className="pk-stage" id="games" aria-label={t("Game examples")}>
        <GameModeCards
          renderCard={(mode) => <DemoCard mode={mode} key={mode.id} />}
        />
      </section>
      <section
        className="pk-how"
        id="how-it-works"
        aria-labelledby="pk-how-title"
      >
        <span className="pk-section-label">{t("How It Works")}</span>
        <h2 id="pk-how-title">
          {c("howFirst")}
          <br />
          <span>{c("howSecond")}</span>
        </h2>
        <div className="pk-steps">
          {([1, 2, 3] as const).map((step) => (
            <article key={step}>
              <span className="pk-step-number">0{step}</span>
              <h3>{c(`step${step}`)}</h3>
              <p>{c(`step${step}Body`)}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="pk-more" aria-labelledby="pk-more-title">
        <div>
          <h2 id="pk-more-title">{t("More ways to play are coming.")}</h2>
          <p>{c("moreBody")}</p>
        </div>
        <div className="pk-more-card">
          <Sparkles
            className="pk-more-spark pk-more-spark-first"
            size={26}
            aria-hidden="true"
          />
          <Sparkles
            className="pk-more-spark pk-more-spark-second"
            size={19}
            aria-hidden="true"
          />
          <span className="pk-more-dot pk-more-dot-first" aria-hidden="true" />
          <span className="pk-more-dot pk-more-dot-second" aria-hidden="true" />
          <span className="pk-more-symbol">
            <Plus size={42} aria-hidden="true" />
          </span>
          <div>
            <h3>{t("More Games")}</h3>
            <p>{t("Coming Soon")}</p>
          </div>
        </div>
      </section>
      <section
        className="pk-finale landing-final-cta"
        aria-labelledby="pk-finale-title"
      >
        <span className="pk-finale-mark" aria-hidden="true">
          <Sparkles size={36} />
        </span>
        <h2 id="pk-finale-title">
          {t("Ready to turn your idea into a game?")}
        </h2>
        <p>{c("finalBody")}</p>
        <Link className="button primary pk-cta" to="/app">
          {t("Start Playing")}
          <ArrowUpRight size={20} />
        </Link>
        <div className="pk-finale-faces" aria-hidden="true">
          {[0, 1, 2].map((index) => (
            <DemoAvatar index={index} key={index} />
          ))}
        </div>
      </section>
    </div>
  );
}
