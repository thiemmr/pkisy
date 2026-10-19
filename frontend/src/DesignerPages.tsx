import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Check,
  Circle,
  LoaderCircle,
  PencilLine,
  RefreshCw,
  Sparkles,
  Users,
} from "lucide-react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { PageBack } from "./PageBack";
import { MODE_LABELS } from "./modeLabels";
import { resultEvent } from "./ResultEnhancements";
import { useLanguage, useT } from "./i18n";
import { useAccount } from "./Account";
import { useParticipantNickname } from "./useParticipantNickname";
import { CharacterFace } from "./Avatar";
import {
  isQuotaError,
  useBilling,
  useBillingText,
  quotaMessage,
} from "./Billing";
import {
  api,
  ApiError,
  clearPendingToken,
  messageOf,
  pendingToken,
  Room,
  setToken,
} from "./api";
import {
  DraftGame,
  completeDraft,
  generateDraft,
  loadDraft,
  loadNickname,
  loadPrompt,
  loadSaved,
  loadWork,
  prepareGeneration,
  refreshDraft,
  saveDraft,
  saveGame,
  saveNickname,
  savePrompt,
} from "./designerState";

const EXAMPLES = [
  "我们四个舍友，测测谁最可能突然创业",
  "我和女朋友想看看谁更了解谁",
  "我们宿舍四个人如果一起创业，看看分别是什么角色",
];
const MORE_EXAMPLES = {
  en: {
    label: "More",
    examples: [
      "Six friends on a trip. Who's most likely to get us lost?",
      "My best friend and I want to test how well we know each other's habits",
      "Our team is running a spaceship. What role would each of us have?",
    ],
  },
  "zh-CN": {
    label: "更多",
    examples: [
      "我们六个朋友一起旅行，看看谁最可能带大家迷路",
      "我和好朋友想测测谁更了解对方的日常习惯",
      "如果我们团队一起驾驶宇宙飞船，看看每个人是什么角色",
    ],
  },
  ja: {
    label: "もっと",
    examples: [
      "友達6人で旅行。みんなを迷子にしそうなのは誰？",
      "親友と、お互いの日常の習慣をどれだけ知っているか試したい",
      "チームで宇宙船を操縦したら、それぞれどんな役割？",
    ],
  },
  ko: {
    label: "더 보기",
    examples: [
      "친구 6명이 여행할 때 누가 모두를 길 잃게 할지 알아보고 싶어요",
      "절친과 서로의 일상 습관을 얼마나 잘 아는지 알아보고 싶어요",
      "우리 팀이 우주선을 운항한다면 각자 어떤 역할일까요?",
    ],
  },
};
const PLACEHOLDER =
  "我们是 4 位认识 5 年的大学室友，想玩毕业后生活主题的社交游戏，生成 8 道题，氛围轻松幽默。";
const STAGES = [
  "正在理解你们的关系……",
  "正在设计题目……",
  "正在避免太无聊的问题……",
  "马上可以开玩……",
];
function ErrorNote({ message }: { message: string }) {
  return message ? (
    <div role="alert" className="error-note">
      {message}
    </div>
  ) : null;
}

export function DesignerHome() {
  const { billing } = useAccount();
  const { open } = useBilling();
  const { language } = useLanguage();
  const t = useT();
  const [prompt, setPrompt] = useState(loadPrompt);
  const [moreExamples, setMoreExamples] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const submitted = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  function submit(e: FormEvent) {
    e.preventDefault();
    if (submitted.current) return;
    if (billing && !billing.can_create) {
      open();
      return;
    }
    if (!prompt.trim()) {
      setError(t("先说说你们是谁，想玩什么吧"));
      input.current?.focus();
      return;
    }
    submitted.current = true;
    try {
      prepareGeneration(prompt, language);
      navigate("/create/generating");
    } catch {
      setError(t("浏览器暂时无法保存草稿，请允许网站使用本地存储"));
      submitted.current = false;
    }
  }
  function example(text: string) {
    setPrompt(text);
    savePrompt(text);
    setError("");
    input.current?.focus();
  }
  return (
    <>
      <PageBack />
      <section className="designer-home">
        <div className="designer-home-intro">
          <div className="designer-cast" aria-hidden="true">
            {[0, 1, 2].map((index) => (
              <CharacterFace key={index} index={index} />
            ))}
          </div>
          <div className="eyebrow">
            <span className="tiny-dot" /> A GAME THAT GETS YOUR GANG
          </div>
          <h1>
            {t("你们的故事，")}
            <br />
            {t("值得")}
            {(language === "en" || language === "ko") && " "}
            <span className="highlight">{t("专属的一局")}</span>
            {language === "zh-CN" || language === "ja" ? "。" : "."}
          </h1>
          <p>{t("舍友的小默契，旅行的小乌龙，聚会的大笑场。")}</p>
        </div>
        <form className="designer-composer" onSubmit={submit}>
          <div className="composer-label">
            <Sparkles size={18} />
            <span>PLAY YOUR OWN STORY</span>
          </div>
          <textarea
            id="game-prompt"
            ref={input}
            value={prompt}
            maxLength={2000}
            aria-label={t(PLACEHOLDER)}
            placeholder={t(PLACEHOLDER)}
            onChange={(e) => {
              setPrompt(e.target.value);
              savePrompt(e.target.value);
              setError("");
            }}
            rows={4}
          />
          <div className="composer-bottom">
            <span>
              <Users size={15} /> {t("最多 20 人 · 默认 8 题")}
            </span>
            <button className="button primary" disabled={!prompt.trim()}>
              {t("生成游戏")} <ArrowRight size={18} />
            </button>
          </div>
          <ErrorNote message={error} />
        </form>
        <div className="prompt-examples">
          <span>{t("从一个小想法开始")}</span>
          <div>
            {(moreExamples
              ? MORE_EXAMPLES[language].examples
              : EXAMPLES.map(t)
            ).map((text) => (
              <button type="button" key={text} onClick={() => example(text)}>
                {text}
                <ArrowRight size={13} />
              </button>
            ))}
            <button
              type="button"
              className="more-examples"
              onClick={() => setMoreExamples((value) => !value)}
            >
              {MORE_EXAMPLES[language].label}
              <RefreshCw size={13} aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>
    </>
  );
}

export function GeneratingPage() {
  const { open } = useBilling();
  const t = useT();
  const [work, setWork] = useState(loadWork);
  const [stage, setStage] = useState(0);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const [busy, setBusy] = useState(true);
  const [remaining, setRemaining] = useState(() =>
    work?.previous_draft_id ? (loadDraft()?.regenerations_remaining ?? 3) : 3,
  );
  const retrying = useRef(false);
  useEffect(() => {
    if (!work) return;
    let active = true;
    setBusy(true);
    setError("");
    setStage(0);
    const timer = setInterval(
      () => setStage((s) => Math.min(s + 1, STAGES.length - 1)),
      3000,
    );
    generateDraft(work)
      .then((draft) => {
        if (!active) return;
        saveDraft(draft);
        navigate("/create/preview", { replace: true });
      })
      .catch(async (e) => {
        if (active) {
          if (isQuotaError(e)) {
            setBusy(false);
            open();
            return;
          }
          setError(
            e instanceof ApiError && e.code === "not_configured"
              ? "游戏生成暂时不可用，可以稍后重试或先玩经典题库"
              : messageOf(e),
          );
          if (e instanceof ApiError && e.code === "regeneration_limit")
            setRemaining(0);
          if (work.previous_draft_id && work.previous_draft_token) {
            try {
              const draft = await refreshDraft({
                draft_id: work.previous_draft_id,
                draft_token: work.previous_draft_token,
              });
              if (active) setRemaining(draft.regenerations_remaining ?? 3);
            } catch {
              /* The generation error remains visible if the draft cannot be refreshed. */
            }
          }
          if (active) setBusy(false);
        }
      })
      .finally(() => {
        clearInterval(timer);
        retrying.current = false;
      });
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [work, navigate]);
  if (!work) return <Navigate to="/app" replace />;
  function retry() {
    if (retrying.current || busy || remaining <= 0) return;
    retrying.current = true;
    const retry = prepareGeneration(
      work!.user_prompt,
      work!.language || "zh-CN",
    );
    if (work!.previous_draft_id) {
      retry.previous_draft_id = work!.previous_draft_id;
      retry.previous_draft_token = work!.previous_draft_token;
      sessionStorage.setItem("designer:work", JSON.stringify(retry));
    }
    setWork(retry);
  }
  return (
    <div className="generating-page">
      <section className="generation-card panel">
        <div className={`generation-symbol ${busy ? "is-generating" : ""}`}>
          <Sparkles size={32} />
          <span>✳</span>
          <span>✦</span>
        </div>
        <span className="eyebrow">A LITTLE MAGIC, A LOT OF YOU</span>
        <h1>{t(error ? "这次没能设计好" : "正在为你们准备一局")}</h1>
        <p>
          {t(
            error
              ? "想法已经记住了，可以再试一次。"
              : "把你们的关系和故事，变成有趣的问题。",
          )}
        </p>
        <div className="generation-stages" aria-live="polite">
          {STAGES.map((label, i) => (
            <div
              className={
                i === stage && busy ? "active" : i < stage ? "complete" : ""
              }
              key={label}
            >
              {i < stage ? (
                <Check size={16} />
              ) : i === stage && busy ? (
                <LoaderCircle className="spin" size={16} />
              ) : (
                <Circle size={14} />
              )}
              <span>{t(label)}</span>
            </div>
          ))}
        </div>
        <ErrorNote message={t(error)} />
        {!busy && (
          <div className="generation-actions">
            <div className="regeneration-controls">
              <button
                className="button primary"
                onClick={retry}
                disabled={remaining <= 0}
              >
                <RefreshCw size={17} /> {t("再试一次")}
              </button>
              {work.previous_draft_id && (
                <span className="retry-count" aria-live="polite">
                  {t("剩余重试次数")} {remaining}
                </span>
              )}
            </div>
            {work.previous_draft_id && (
              <PageBack
                className="button secondary"
                fallbackTo="/create/preview"
                fallbackLabel={t("返回游戏概要")}
              />
            )}
            <Link className="button secondary" to="/app">
              {t("修改描述")}
            </Link>
          </div>
        )}
        <div className="generation-brief">
          <span>{t("你们想玩的是")}</span>
          <p>{work.user_prompt}</p>
        </div>
        <p className="under-note">{t("先确认游戏概要，题目在开场后揭晓。")}</p>
      </section>
      {error && (
        <Link className="classic-fallback" to="/create">
          {t("也可以先玩经典题库")} <ArrowRight size={13} />
        </Link>
      )}
    </div>
  );
}

const TONES: Record<string, string> = {
  funny: "搞笑一点",
  casual: "轻松随意",
  friendly: "友好热闹",
  chaotic: "脑洞大开",
  warm: "温暖一点",
};
export function PreviewPage() {
  const bt = useBillingText();
  const { refresh } = useAccount();
  const { open } = useBilling();
  const { adoptGameLanguage } = useLanguage();
  const t = useT();
  const [draft, setDraft] = useState<DraftGame | null>(loadDraft);
  const [prompt, setPrompt] = useState(() => loadPrompt());
  const [editing, setEditing] = useState(false);
  const [nickname, setNickname] = useParticipantNickname(loadNickname);
  const [saved, setSaved] = useState(loadSaved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const creating = useRef(false);
  const regenerating = useRef(false);
  const navigate = useNavigate();
  const completed = Boolean(
    draft && saved?.draftRequestId === draft.draft_id && saved.roomId,
  );
  useEffect(() => {
    if (completed && draft) completeDraft(draft.draft_id);
  }, [completed, draft?.draft_id]);
  useEffect(() => {
    if (draft?.summary.language) adoptGameLanguage(draft.summary.language);
  }, [draft?.summary.language, adoptGameLanguage]);
  useEffect(() => {
    if (!draft || completed) return;
    let active = true;
    refreshDraft(draft, false)
      .then((updated) => {
        if (active && !creating.current) {
          saveDraft(updated, false);
          setDraft(updated);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [draft?.draft_id, draft?.draft_token, completed]);
  if (!draft || completed) return <Navigate to="/app" replace />;
  const game = draft.summary;
  const remaining = draft.regenerations_remaining ?? 3;
  function regenerate(newPrompt = loadPrompt()) {
    if (busy || regenerating.current || remaining <= 0) return;
    regenerating.current = true;
    prepareGeneration(newPrompt, game.language || "zh-CN", draft!);
    navigate("/create/generating");
  }
  async function create(e: FormEvent) {
    e.preventDefault();
    if (creating.current || !nickname.trim() || !draft) return;
    creating.current = true;
    setBusy(true);
    setError("");
    saveNickname(nickname.trim());
    let gameId = saved?.draftRequestId === draft.draft_id ? saved.id : null;
    try {
      const creationToken = pendingToken("ai-game:" + draft.draft_id);
      if (!gameId) {
        const created = await api<{ id: string }>("/games", "POST", {
          draft_id: draft.draft_id,
          draft_token: draft.draft_token,
          creation_token: creationToken,
        });
        gameId = created.id;
        const savedGame = { id: gameId, draftRequestId: draft.draft_id };
        saveGame(savedGame);
        setSaved(savedGame);
      }
      const response = await api<{ room: Room; session_token: string }>(
        "/rooms",
        "POST",
        {
          game_id: gameId,
          game_token: creationToken,
          nickname: nickname.trim(),
          session_token: pendingToken("ai-room:" + draft.draft_id),
        },
      );
      setToken(response.room.id, response.session_token);
      const source = sessionStorage.getItem("remix-source:" + draft.draft_id);
      if (source) {
        resultEvent(source, "same_game_created");
        sessionStorage.removeItem("remix-source:" + draft.draft_id);
      }
      saveGame({
        id: gameId,
        draftRequestId: draft.draft_id,
        roomId: response.room.id,
      });
      clearPendingToken("ai-game:" + draft.draft_id);
      clearPendingToken("ai-room:" + draft.draft_id);
      await refresh();
      completeDraft(draft.draft_id);
      navigate(`/room/${response.room.id}`, { replace: true });
    } catch (e) {
      if (isQuotaError(e)) {
        setError(bt(quotaMessage));
        open();
        return;
      }
      setError(
        (gameId ? "游戏已保存，房间暂时没能创建。点击按钮重试即可。 " : "") +
          messageOf(e),
      );
    } finally {
      creating.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="preview-page">
      <div className="preview-heading">
        <div>
          <span className="eyebrow">YOUR GAME, BEFORE THE GANG ARRIVES</span>
          <h1>{t("这一局，像不像你们？")}</h1>
          <p>{t("确认主题和氛围，和朋友一起在开场时发现题目。")}</p>
        </div>
        <div className="regeneration-controls">
          <button
            type="button"
            className="button secondary"
            disabled={busy || remaining <= 0}
            onClick={() => regenerate()}
          >
            <RefreshCw size={16} /> {t("重新生成")}
          </button>
          <span className="retry-count" aria-live="polite">
            {t("剩余重试次数")} {remaining}
          </span>
        </div>
      </div>
      <div className="preview-grid">
        <section className="panel preview-questions">
          <div className="preview-game-heading">
            <h2>{game.title}</h2>
            <p>{game.description}</p>
            <div className="preview-badges">
              <span>{t(MODE_LABELS[game.game_mode])}</span>
              <span>
                {game.question_count} {t("道题")}
              </span>
              <span>{t(TONES[game.tone])}</span>
            </div>
          </div>
          {game.adaptation_note && (
            <div className="adaptation-note">{game.adaptation_note}</div>
          )}
          <dl className="game-summary-details">
            <div>
              <dt>{t("玩法")}</dt>
              <dd>{game.gameplay}</dd>
            </div>
            <div>
              <dt>{t("题目数量")}</dt>
              <dd>
                {game.question_count} {t("道")}
              </dd>
            </div>
            <div>
              <dt>{t("支持人数")}</dt>
              <dd>
                {game.min_participants === game.max_participants
                  ? `${t("恰好")} ${game.min_participants} ${t("人")}`
                  : `${game.min_participants}–${game.max_participants} ${t("人")}`}
              </dd>
            </div>
            <div>
              <dt>{t("氛围")}</dt>
              <dd>{t(TONES[game.tone])}</dd>
            </div>
          </dl>
        </section>
        <aside className="preview-sidebar">
          <form className="panel preview-create" onSubmit={create}>
            <span className="icon-tile">
              <Users size={23} />
            </span>
            <label>
              {t("你的昵称")}
              <input
                value={nickname}
                maxLength={20}
                disabled={busy}
                onChange={(e) => setNickname(e.target.value)}
                placeholder={t("朋友们怎么称呼你？")}
                required
                autoComplete="nickname"
              />
            </label>
            <ErrorNote message={error} />
            <button
              className="button primary full"
              disabled={busy || !nickname.trim()}
            >
              {busy ? (
                <>
                  <LoaderCircle className="spin" size={17} />{" "}
                  {t("正在准备房间…")}
                </>
              ) : (
                <>
                  {t(
                    saved?.draftRequestId === draft.draft_id
                      ? "重试创建房间"
                      : "创建房间",
                  )}{" "}
                  <ArrowRight size={18} />
                </>
              )}
            </button>
          </form>
          <div className="panel preview-prompt">
            <button
              className="text-button"
              type="button"
              disabled={busy || remaining <= 0}
              onClick={() => setEditing(!editing)}
            >
              <PencilLine size={13} /> {t("调整要求")}
            </button>
            {editing && (
              <div className="prompt-editor">
                <label htmlFor="edited-prompt">{t("主题描述")}</label>
                <textarea
                  id="edited-prompt"
                  value={prompt}
                  maxLength={2000}
                  rows={5}
                  onChange={(e) => setPrompt(e.target.value)}
                />
                <button
                  className="button secondary full"
                  disabled={busy || !prompt.trim() || remaining <= 0}
                  onClick={() => regenerate(prompt)}
                >
                  {t("按新要求生成")} <ArrowRight size={15} />
                </button>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
