import {
  lazy,
  Suspense,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  ArrowRight,
  Check,
  Copy,
  Crown,
  Heart,
  Link2,
  LoaderCircle,
  Radio,
  Share2,
  Users,
  X,
} from "lucide-react";
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  type Location,
} from "react-router-dom";
import {
  api,
  clearPendingToken,
  clearToken,
  messageOf,
  pendingToken,
  Result,
  Room,
  roomApi,
  setToken,
} from "./api";
import { Avatar } from "./Avatar";
import { QuestionRenderer } from "./QuestionRenderer";
import { ResultRenderer } from "./ResultRenderer";
import { MODE_LABELS } from "./modeLabels";
import { useRoom } from "./useRoom";
import { useParticipantNickname } from "./useParticipantNickname";
import { DesignerHome, GeneratingPage, PreviewPage } from "./DesignerPages";
import { AnalysisStatus, ResultTools, resultEvent } from "./ResultEnhancements";
import { questionProgress, useLanguage, useT } from "./i18n";
import { SettingsMenu } from "./SettingsMenu";
import { ResultFeedbackLink, openFeedback, useFeedbackText } from "./Feedback";
import { AnswerPrivacyNotice } from "./AnswerPrivacyNotice";
import { LandingPage } from "./LandingPage";
import { PricePage } from "./PricePage";
import { PageBack } from "./PageBack";
import { BlogPage } from "./BlogPage";
import { blogUi, useBlogText } from "./blogContent";
import { usePlatformText } from "./platformContent";
const PricingFaqPage = lazy(() =>
  import("./PricingFaq").then((module) => ({ default: module.PricingFaqPage })),
);
import { LegalLinks, LegalPage } from "./LegalPages";
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from "./support";
import { AccountEntry, LoginModal, SaveResult, useAccount } from "./Account";
import {
  CreditsNote,
  isQuotaError,
  useBilling,
  useBillingText,
  quotaMessage,
} from "./Billing";
const MePage = lazy(() =>
  import("./MyGames").then((module) => ({ default: module.MePage })),
);
const TrashPage = lazy(() =>
  import("./TrashPage").then((module) => ({ default: module.TrashPage })),
);
const AdminLayout = lazy(() =>
  import("./AdminLayout").then((module) => ({ default: module.AdminLayout })),
);
const AdminAnalyticsPage = lazy(() =>
  import("./AdminAnalyticsPage").then((module) => ({
    default: module.AdminAnalyticsPage,
  })),
);
const AdminPage = lazy(() =>
  import("./AdminPage").then((module) => ({ default: module.AdminPage })),
);
const AdminPaymentTestPage = lazy(() =>
  import("./AdminPaymentTestPage").then((module) => ({
    default: module.AdminPaymentTestPage,
  })),
);
const AdminBlogPage = lazy(() =>
  import("./AdminBlogPage").then((module) => ({
    default: module.AdminBlogPage,
  })),
);
import {
  GameBack,
  GameNavigationScroll,
  useGameReturn,
} from "./gameNavigation";
import { useTheme } from "./theme";
import { HostLeaveDialog } from "./HostLeaveDialog";
import piksyLogo from "./assets/piksy-wordmark.svg";
import piksyLogoDark from "./assets/piksy-wordmark-dark.svg";

function Logo() {
  const t = useT();
  const { theme } = useTheme();
  return (
    <Link className="brand" to="/" aria-label={t("返回首页")}>
      <img
        className="brand-mark brand-wordmark"
        src={theme === "dark" ? piksyLogoDark : piksyLogo}
        alt="Piksy"
        width={515}
        height={225}
      />
    </Link>
  );
}
function Layout({
  children,
  platform = false,
}: {
  children: ReactNode;
  platform?: boolean;
}) {
  const t = useT();
  const location = useLocation();
  const blogText = useBlogText();
  const platformText = usePlatformText();
  const feedbackText = useFeedbackText();
  return (
    <>
      <header
        className={`header${platform ? " platform-header" : ""}${location.pathname === "/" ? " home-header" : ""}`}
      >
        <Logo />
        <div className="header-actions">
          {location.pathname === "/" && (
            <div className="header-nav-links">
              <button
                type="button"
                className="header-feedback"
                aria-haspopup="dialog"
                onClick={(event) => openFeedback(event.currentTarget)}
              >
                {feedbackText("意见反馈")}
              </button>
              <Link className="header-blog" to="/blog">
                {blogText(blogUi.label)}
              </Link>
              <Link className="header-pricing" to="/price">
                {platformText("Pricing")}
              </Link>
            </div>
          )}
          <AccountEntry
            returnTo={
              platform && location.pathname === "/" ? "/app" : undefined
            }
          />
          <SettingsMenu />
        </div>
      </header>
      <main className={platform ? "platform-main" : "product-main"}>
        {children}
      </main>
      <footer className={`site-footer${platform ? " platform-footer" : ""}`}>
        <span>{t("一点好奇，一群朋友。")}</span>
        <span className="footer-signoff">
          MADE FOR GOOD COMPANY <Heart size={12} />
        </span>
        <LegalLinks footer />
        {location.pathname === "/" && (
          <a className="footer-support" href={SUPPORT_MAILTO}>
            {SUPPORT_EMAIL}
          </a>
        )}
      </footer>
    </>
  );
}
function ErrorNote({ message }: { message: string }) {
  return message ? (
    <div role="alert" className="error-note">
      {message}
    </div>
  ) : null;
}
function Busy({ label = "正在连接房间…" }: { label?: string }) {
  const t = useT();
  return (
    <div className="loading-state">
      <LoaderCircle className="spin" />
      <p>{t(label)}</p>
    </div>
  );
}
function Back({ to = "/app" }: { to?: string }) {
  const t = useT();
  return (
    <PageBack
      fallbackTo={to}
      fallbackLabel={t(
        to === "/app" ? "返回游戏" : to === "/" ? "返回首页" : "返回房间",
      )}
    />
  );
}
function ShareButton({
  url,
  title,
  label = "复制链接",
  native = false,
}: {
  url: string;
  title: string;
  label?: string;
  native?: boolean;
}) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  async function share() {
    try {
      if (native && navigator.share) {
        await navigator.share({ title, url });
        return;
      }
      if (!navigator.clipboard) {
        setManual(true);
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2400);
    } catch (e) {
      if (!(e instanceof Error && e.name === "AbortError")) setManual(true);
    }
  }
  return (
    <>
      <button className="button secondary" onClick={share}>
        {copied ? (
          <Check size={17} />
        ) : native ? (
          <Share2 size={17} />
        ) : (
          <Copy size={17} />
        )}{" "}
        {copied ? t("已复制") : t(label)}
      </button>
      {manual && (
        <div className="manual-copy">
          <span>{t("长按或选中复制链接")}</span>
          <input
            aria-label={t("分享链接")}
            value={url}
            readOnly
            onFocus={(e) => e.target.select()}
          />
          <button
            className="icon-button"
            aria-label={t("关闭链接")}
            onClick={() => setManual(false)}
          >
            <X size={16} />
          </button>
        </div>
      )}
    </>
  );
}

function Home() {
  return (
    <Layout>
      <DesignerHome />
    </Layout>
  );
}

function Create() {
  const bt = useBillingText();
  const { refresh } = useAccount();
  const { open } = useBilling();
  const { language } = useLanguage();
  const t = useT();
  const navigate = useNavigate();
  const defaultTitles = {
    "zh-CN": "今晚，谁最可能？",
    en: "Who is most likely tonight?",
    ja: "今夜、一番ありそうなのは誰？",
    ko: "오늘 밤 누가 가장 그럴까?",
  };
  const [title, setTitle] = useState(
    () => sessionStorage.getItem("classic:title") || defaultTitles[language],
  );
  useEffect(() => {
    setTitle((current) =>
      Object.values(defaultTitles).includes(current)
        ? defaultTitles[language]
        : current,
    );
  }, [language]);
  const [nickname, setNickname] = useParticipantNickname();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const data = await api<{ room: Room; session_token: string }>(
        "/rooms",
        "POST",
        {
          title: title.trim(),
          nickname: nickname.trim(),
          game_mode: "most_likely",
          language,
          session_token: pendingToken("create"),
        },
      );
      setToken(data.room.id, data.session_token);
      clearPendingToken("create");
      await refresh();
      const source = sessionStorage.getItem("classic:source");
      if (source) {
        resultEvent(source, "same_game_created");
        sessionStorage.removeItem("classic:source");
      }
      navigate(`/room/${data.room.id}`);
    } catch (e) {
      setError(messageOf(e));
      if (isQuotaError(e)) {
        setError(bt(quotaMessage));
        open();
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <Layout>
      <div className="narrow-page">
        <Back />
        <div className="page-heading">
          <span className="eyebrow">A LITTLE GET-TOGETHER</span>
          <h1>{t("今晚，玩点什么？")}</h1>
          <p>{t("给这局取个名字，然后喊朋友来。")}</p>
        </div>
        <form className="panel create-form" onSubmit={submit}>
          <div className="mode-card">
            <span className="mode-symbol">↗</span>
            <div>
              <h3>{t("谁最可能")}</h3>
              <p>{t("朋友眼中的你，比你想象的更有趣。")}</p>
            </div>
            <span className="small-badge">{t("本局模式")}</span>
          </div>
          <label>
            {t("游戏名称")}
            <input
              required
              maxLength={60}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("例如：周五快乐局")}
              autoComplete="off"
            />
          </label>
          <label>
            {t("你的昵称")}
            <input
              required
              maxLength={20}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder={t("朋友们怎么称呼你？")}
              autoComplete="nickname"
            />
          </label>
          <div className="form-note">
            <Users size={17} />
            <span>{t("2–20 人 · 随机 8 题 · 不用注册")}</span>
          </div>
          <ErrorNote message={error} />
          <CreditsNote />
          <button
            disabled={busy || !title.trim() || !nickname.trim()}
            className="button primary full"
          >
            {busy ? (
              <LoaderCircle className="spin" size={18} />
            ) : (
              <>
                {t("创建房间")} <ArrowRight size={19} />
              </>
            )}
          </button>
        </form>
        <p className="under-note">{t("房间准备好，快乐马上到。")}</p>
      </div>
    </Layout>
  );
}

function RoomPage({ playing = false }: { playing?: boolean }) {
  const { language, adoptGameLanguage } = useLanguage();
  const t = useT();
  const { roomId = "" } = useParams();
  const { room, error, refresh, accept } = useRoom(roomId);
  const navigate = useNavigate();
  const pageLocation = useLocation();
  const gameReturn = useGameReturn();
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [nickname, setNickname] = useParticipantNickname();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  useEffect(() => {
    if (room?.language) adoptGameLanguage(room.language);
  }, [room?.language, adoptGameLanguage]);
  useEffect(() => {
    if (!room) return;
    if (room.status === "FINISHED" || room.status === "ANALYZING")
      navigate(`/${room.me ? "result" : "share"}/${roomId}`, {
        replace: true,
        state: pageLocation.state,
      });
    else if (
      room.me &&
      ["PLAYING", "CALCULATING"].includes(room.status) &&
      !playing
    )
      navigate(`/play/${roomId}`, { replace: true, state: pageLocation.state });
    else if (room.status === "WAITING" && playing)
      navigate(`/room/${roomId}`, { replace: true, state: pageLocation.state });
  }, [room, playing, roomId, navigate, pageLocation.state]);
  useEffect(() => {
    if (room && (room.status === "CANCELLED" || !room.me?.is_host))
      setConfirmLeave(false);
  }, [room]);
  function requestLeave() {
    if (busy) return;
    setActionError("");
    if (room?.me?.is_host) setConfirmLeave(true);
    else void action("/leave");
  }
  async function join(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setActionError("");
    try {
      const data = await api<{ room: Room; session_token: string }>(
        roomApi(roomId, "/participants"),
        "POST",
        {
          nickname: nickname.trim(),
          session_token: pendingToken("join:" + roomId),
        },
      );
      setToken(roomId, data.session_token);
      clearPendingToken("join:" + roomId);
      accept(data.room);
    } catch (e) {
      setActionError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  async function action(path: string) {
    if (busy) return;
    setBusy(true);
    setActionError("");
    try {
      await api<Room>(roomApi(roomId, path), "POST", {}, roomId);
      if (path === "/leave") {
        clearToken(roomId);
        navigate(gameReturn.to, { state: gameReturn.state });
        return;
      }
      await refresh();
    } catch (e) {
      setActionError(messageOf(e));
      await refresh();
    } finally {
      setBusy(false);
    }
  }
  if (!room)
    return (
      <Layout>
        <div className="narrow-page">
          <GameBack />
          {error ? (
            <>
              <ErrorNote message={error} />
              <button
                className="button secondary"
                onClick={() => void refresh()}
              >
                {t("重新连接")}
              </button>
            </>
          ) : (
            <Busy />
          )}
        </div>
      </Layout>
    );
  const waiting = room.status === "WAITING";
  const url = `${location.origin}/room/${roomId}`;
  const leaveDialog = confirmLeave ? (
    <HostLeaveDialog
      busy={busy}
      error={actionError}
      onCancel={() => setConfirmLeave(false)}
      onConfirm={() => void action("/leave")}
    />
  ) : null;
  if (room.status === "CANCELLED")
    return (
      <Layout>
        <div className="narrow-page">
          <GameBack />
          <section className="panel ended-room">
            <h1>{t("这局游戏已结束")}</h1>
            <p>{t("房间已关闭，无法继续游戏。可以和朋友们重新开一局。")}</p>
            <PageBack
              className="button primary"
              fallbackTo={gameReturn.to}
              fallbackState={gameReturn.state}
              fallbackLabel={t("返回游戏")}
            />
          </section>
        </div>
      </Layout>
    );
  if (playing && room.me && !waiting)
    return (
      <>
        <PlayContent
          room={room}
          error={error}
          refresh={refresh}
          accept={accept}
          onLeave={requestLeave}
          leaving={busy}
        />
        {leaveDialog}
      </>
    );
  return (
    <Layout>
      <div className="room-page">
        <GameBack />
        <div className="room-heading">
          <div>
            <span className="eyebrow">THE GANG’S ALMOST HERE</span>
            <h1>{room.title}</h1>
            <p>
              {t(
                waiting
                  ? "先集合，等朋友们一起开场。"
                  : "这局正在进行，等大家揭晓结果。",
              )}
            </p>
          </div>
        </div>
        <div className="room-grid">
          <section className="panel members-panel">
            <div className="panel-title">
              <h2>
                {t("本局好友")}{" "}
                <span className="count-badge">
                  {room.participants.length} / {room.max_participants}
                </span>
              </h2>
              <Users size={20} />
            </div>
            <div className="member-list">
              {room.participants.map((p, i) => (
                <div className="member" key={p.id} data-status={p.status}>
                  <Avatar
                    name={p.nickname}
                    index={i}
                    src={p.avatar_url}
                    account
                  />
                  <span className="member-name">
                    {p.nickname}{" "}
                    {p.id === room.me?.id && <small>{t("你")}</small>}
                  </span>
                  {p.is_host ? (
                    <span className="host-badge">
                      <Crown size={13} /> {t("房主")}
                    </span>
                  ) : (
                    <span className="member-ready">
                      {t(p.status === "FINISHED" ? "已完成" : "已加入")}
                    </span>
                  )}
                </div>
              ))}
              {waiting &&
                Array.from(
                  { length: Math.max(0, 2 - room.participants.length) },
                  (_, i) => (
                    <div className="member empty-member" key={"empty" + i}>
                      <span className="avatar empty-avatar">+</span>
                      <span>{t("留一个位置给朋友")}</span>
                    </div>
                  ),
                )}
            </div>
            {room.me && waiting && (
              <>
                <ErrorNote message={actionError} />
                <button
                  className="button primary full"
                  disabled={
                    busy ||
                    !room.me.is_host ||
                    room.participants.length < room.min_participants
                  }
                  onClick={() => void action("/start")}
                >
                  {busy ? (
                    <LoaderCircle className="spin" size={18} />
                  ) : room.me.is_host ? (
                    <>
                      {t("开始游戏")} <ArrowRight size={18} />
                    </>
                  ) : (
                    t("等待房主开始")
                  )}
                </button>
                <button
                  className="text-button leave-button"
                  disabled={busy}
                  onClick={requestLeave}
                >
                  {t("退出房间")}
                </button>
              </>
            )}
            {!room.me && waiting && (
              <form className="join-form" onSubmit={join}>
                <label>
                  {t("你叫什么？")}
                  <input
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder={t("输入朋友熟悉的昵称")}
                    required
                    maxLength={20}
                    autoComplete="nickname"
                  />
                </label>
                <ErrorNote message={actionError} />
                <button
                  className="button primary full"
                  disabled={
                    busy ||
                    !nickname.trim() ||
                    room.participants.length >= room.max_participants
                  }
                >
                  {busy ? (
                    <LoaderCircle className="spin" size={18} />
                  ) : room.participants.length >= room.max_participants ? (
                    t("房间已满")
                  ) : (
                    <>
                      {t("加入这一局")} <ArrowRight size={18} />
                    </>
                  )}
                </button>
              </form>
            )}
            {!room.me && !waiting && (
              <div className="info-note">
                {t(
                  "游戏已开始，参与名单已锁定。已加入的朋友请使用原来的浏览器继续答题。",
                )}
              </div>
            )}
            <ErrorNote message={error} />
          </section>
          <aside>
            <div className="panel invite-panel">
              <span className="icon-tile">
                <Link2 size={22} />
              </span>
              <h2>{t("好朋友，就差你了")}</h2>
              <div className="room-code">
                <span>{t("房间码")}</span>
                <strong>{room.room_code}</strong>
              </div>
              <div className="link-preview" title={url}>
                {url}
              </div>
              <ShareButton url={url} title={room.title} />
              <ShareButton
                url={url}
                title={room.title}
                native
                label="邀请朋友"
              />
            </div>
            <div className="room-rules">
              <span>{t("这一局怎么玩？")}</span>
              <p>{room.gameplay_translations?.[language] || room.gameplay}</p>
            </div>
          </aside>
        </div>
      </div>
      {leaveDialog}
    </Layout>
  );
}

function PlayContent({
  room,
  error,
  refresh,
  accept,
  onLeave,
  leaving,
}: {
  room: Room;
  error: string;
  refresh: () => Promise<void>;
  accept: (state: Room) => void;
  onLeave: () => void;
  leaving: boolean;
}) {
  const { language } = useLanguage();
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [selection, setSelection] = useState<{
    questionKey: string;
    value: string;
  } | null>(null);
  const [actionError, setActionError] = useState("");
  const answers = room.me?.answers ?? [];
  const question = room.questions.find(
    (q) => !answers.some((a) => a.question_id === q.id),
  );
  const questionKey = `${room.id}:${room.mode_phase}:${question?.id}`;
  const selected =
    selection?.questionKey === questionKey ? selection.value : "";
  async function vote(selection: string) {
    if (busy || !question) return;
    setBusy(true);
    setSelection({ questionKey, value: selection });
    setActionError("");
    try {
      accept(
        await api<Room>(
          roomApi(room.id, "/answers"),
          "POST",
          {
            question_id: question.id,
            answer_type: question.type,
            ...(question.type === "player_vote"
              ? { target_participant_id: selection }
              : { selected_option_id: selection }),
          },
          room.id,
        ),
      );
    } catch (e) {
      setActionError(messageOf(e));
      await refresh();
    } finally {
      setBusy(false);
      setSelection(null);
    }
  }
  const finished = room.me?.phase_complete || !question;
  const selfPhase = room.mode_phase === "SELF_ANSWER";
  const phaseLabel =
    room.game_mode === "knows_me"
      ? selfPhase
        ? t("第一轮 · 回答自己")
        : t("第二轮 · 猜猜对方")
      : t(MODE_LABELS[room.game_mode]);
  return (
    <Layout>
      <div className="play-page">
        <div className="play-heading-actions">
          <GameBack />
          {room.me?.is_host && room.status === "PLAYING" && (
            <button
              className="text-button leave-button"
              disabled={leaving || busy}
              onClick={onLeave}
            >
              {t("退出游戏")}
            </button>
          )}
        </div>
        <div className="play-top">
          <span className="game-title">{room.title}</span>
        </div>
        <p className="phase-label">{phaseLabel}</p>
        <AnswerPrivacyNotice
          mode={room.game_mode}
          privacy={room.answer_privacy}
        />
        <div className="progress-caption">
          <span>
            {finished
              ? t("你的选择，已全部送达")
              : questionProgress(
                  language,
                  answers.length + 1,
                  room.questions.length,
                )}
          </span>
          <span>
            {Math.round((answers.length / room.questions.length) * 100)}%
          </span>
        </div>
        <div className="progress-track">
          <span
            style={{
              width: `${(answers.length / room.questions.length) * 100}%`,
            }}
          />
        </div>
        {finished ? (
          <section className="panel finished-panel">
            <span className="complete-icon">
              <Check size={36} />
            </span>
            <span className="eyebrow">YOUR PART IS DONE</span>
            <h1>
              {t(
                room.status === "CALCULATING"
                  ? "正在揭晓结果…"
                  : selfPhase
                    ? "真实答案已保存，等待对方"
                    : "已完成，等待其他人",
              )}
            </h1>
            <p>
              {t("你的直觉已经就位，")}
              <br />
              {t("等朋友们交出最后的选择。")}
            </p>
            <div className="finished-counter">
              <strong>{room.finished_count}</strong>
              <span>
                / {room.participants.length} {t("人已完成")}
              </span>
            </div>
            <div className="waiting-avatars">
              {room.participants.map((p, i) => (
                <div key={p.id}>
                  <span className="waiting-avatar">
                    <Avatar
                      name={p.nickname}
                      index={i}
                      src={p.avatar_url}
                      account
                    />
                    {p.status === "FINISHED" && (
                      <span className="done-check">
                        <Check size={11} />
                      </span>
                    )}
                  </span>
                  <span>{p.nickname}</span>
                </div>
              ))}
            </div>
            <p className="under-note">
              <Radio size={14} />{" "}
              {t(
                selfPhase
                  ? "两人完成后，一起进入猜测阶段"
                  : "全员完成后，自动揭晓",
              )}
            </p>
          </section>
        ) : (
          <>
            <QuestionRenderer
              key={questionKey}
              room={room}
              question={question!}
              busy={busy}
              selected={selected}
              submit={vote}
            />
          </>
        )}
        <ErrorNote message={actionError || error} />
      </div>
    </Layout>
  );
}

function ResultsPage({ publicView = false }: { publicView?: boolean }) {
  const { adoptGameLanguage } = useLanguage();
  const t = useT();
  const { roomId = "" } = useParams();
  const pageLocation = useLocation();
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshIndex, setRefreshIndex] = useState(0);
  useEffect(() => {
    if (result?.language) adoptGameLanguage(result.language);
  }, [result?.language, adoptGameLanguage]);
  useEffect(() => {
    let alive = true;
    let fetching = false;
    let timer: ReturnType<typeof setTimeout>;
    const fetchResult = async () => {
      if (!alive || fetching) return;
      clearTimeout(timer);
      if (document.visibilityState === "hidden") {
        timer = setTimeout(() => void fetchResult(), 10000);
        return;
      }
      fetching = true;
      try {
        const r = await api<Result>(
          roomApi(roomId, publicView ? "/share" : "/result"),
          "GET",
          undefined,
          publicView ? undefined : roomId,
        );
        if (!alive) return;
        setResult(r);
        setError("");
        const eventType = publicView ? "share_opened" : "result_viewed",
          key = `result-view:${roomId}:${eventType}`;
        if (!sessionStorage.getItem(key)) {
          sessionStorage.setItem(key, "1");
          resultEvent(roomId, eventType);
        }
        if (
          r.analysis.status === "pending" ||
          r.analysis.status === "processing"
        )
          timer = setTimeout(() => void fetchResult(), 2000);
        // Another player can retry a failed analysis. Keep reconciling the
        // server state so this page (including public shares) does not stay stale.
        else if (r.analysis.status === "failed")
          timer = setTimeout(() => void fetchResult(), 10000);
      } catch (e) {
        if (alive) {
          setError(messageOf(e));
          timer = setTimeout(() => void fetchResult(), 5000);
        }
      } finally {
        fetching = false;
        if (alive) setLoading(false);
      }
    };
    const resume = () => {
      if (document.visibilityState === "visible") void fetchResult();
    };
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    void fetchResult();
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [roomId, publicView, refreshIndex]);
  if (loading)
    return (
      <Layout>
        <div className="narrow-page">
          <GameBack />
          <Busy label="正在打开这局的故事…" />
        </div>
      </Layout>
    );
  if (!result)
    return (
      <Layout>
        <div className="narrow-page">
          <GameBack />
          <ErrorNote message={error} />
          <Link
            className="button secondary"
            to={`/room/${roomId}`}
            state={pageLocation.state}
          >
            {t("查看房间")}
          </Link>
        </div>
      </Layout>
    );
  const sharedUrl = `${location.origin}/share/${roomId}`;
  return (
    <Layout>
      <div className="results-page">
        <GameBack />
        <section className="result-hero">
          <div>
            <span className="eyebrow">
              {publicView ? "A STORY WORTH SHARING" : "THE RESULTS ARE IN"}
            </span>
            <div className="result-title-line">
              <h1>{result.title}</h1>
              <span className="result-spark">✳</span>
            </div>
            <p>
              {result.title} <span>·</span> {result.participant_count}{" "}
              {t("位朋友")} <span>·</span> {result.question_count} {t("个问题")}
            </p>
          </div>
          <div className="result-share">
            <ShareButton
              url={sharedUrl}
              title={result.title}
              label="复制结果链接"
            />
            <ShareButton
              url={sharedUrl}
              title={result.title}
              native
              label="分享这一局"
            />
          </div>
        </section>
        <AnalysisStatus
          result={result}
          retry={async () => setRefreshIndex((i) => i + 1)}
        />
        <ErrorNote message={error} />
        <ResultRenderer result={result} />
        <ResultTools result={result} />
        {!publicView && (
          <SaveResult roomId={roomId} saved={result.saved_to_account} />
        )}
        <div className="result-bottom">
          <p>{t("朋友的答案，是下一次聊天的开场白。")}</p>
          <Link className="button primary" to="/app">
            {t("再约一局")} <ArrowRight size={18} />
          </Link>
        </div>
        <ResultFeedbackLink />
      </div>
    </Layout>
  );
}

export default function App() {
  const t = useT();
  const location = useLocation();
  const loginOpen = ["/login", "/register", "/reset-password"].includes(
    location.pathname,
  );
  const background = location.state?.backgroundLocation as Location | undefined;
  const blogReturn =
    new URLSearchParams(location.search).get("return_to") || "";
  // Keep the originating page mounted, including unsent game requirements.
  // Direct login links and refreshes open over the game homepage.
  const pageLocation = loginOpen
    ? background &&
      !["/login", "/register", "/reset-password"].includes(background.pathname)
      ? background
      : {
          ...location,
          pathname:
            new URLSearchParams(location.search).get("return_to") === "/"
              ? "/"
              : new URLSearchParams(location.search).get("return_to") ===
                  "/price"
                ? "/price"
                : [
                      "/admin",
                      "/admin/blog",
                      "/admin/grants",
                      "/admin/payment-test",
                      "/admin/analytics",
                    ].includes(blogReturn)
                  ? blogReturn
                  : new URLSearchParams(location.search).get("return_to") ===
                      "/faq"
                    ? "/faq"
                    : blogReturn.split("?")[0] === "/me/trash"
                      ? "/me/trash"
                      : /^\/blog(?:\/[a-z0-9-]+)?$/.test(blogReturn)
                        ? blogReturn
                        : ["/terms", "/privacy", "/refund"].includes(blogReturn)
                          ? blogReturn
                          : "/app",
          search: "",
          hash: "",
        }
    : location;
  return (
    <>
      <GameNavigationScroll />
      <Suspense
        fallback={
          <div className="loading-state">
            <LoaderCircle aria-label="Loading" />
          </div>
        }
      >
        <Routes location={pageLocation}>
          <Route
            path="/"
            element={
              <Layout platform>
                <LandingPage />
              </Layout>
            }
          />
          <Route path="/app" element={<Home />} />
          <Route
            path="/blog"
            element={
              <Layout platform>
                <BlogPage />
              </Layout>
            }
          />
          <Route
            path="/blog/:slug"
            element={
              <Layout platform>
                <BlogPage detail />
              </Layout>
            }
          />
          <Route
            path="/admin"
            element={
              <Layout>
                <AdminLayout />
              </Layout>
            }
          >
            <Route index element={<Navigate to="/admin/analytics" replace />} />
            <Route path="analytics" element={<AdminAnalyticsPage />} />
            <Route path="grants" element={<AdminPage />} />
            <Route path="payment-test" element={<AdminPaymentTestPage />} />
            <Route path="blog" element={<AdminBlogPage />} />
          </Route>
          <Route
            path="/price"
            element={
              <Layout platform>
                <PricePage />
              </Layout>
            }
          />
          <Route
            path="/faq"
            element={
              <Layout platform>
                <PricingFaqPage />
              </Layout>
            }
          />
          {(["terms", "privacy", "refund"] as const).map((policy) => (
            <Route
              key={policy}
              path={`/${policy}`}
              element={
                <Layout platform>
                  <LegalPage policy={policy} />
                </Layout>
              }
            />
          ))}
          <Route
            path="/me"
            element={
              <Layout>
                <MePage />
              </Layout>
            }
          />
          <Route path="/create" element={<Create />} />
          <Route
            path="/me/trash"
            element={
              <Layout>
                <TrashPage />
              </Layout>
            }
          />
          <Route
            path="/create/generating"
            element={
              <Layout>
                <GeneratingPage />
              </Layout>
            }
          />
          <Route
            path="/create/preview"
            element={
              <Layout>
                <PreviewPage />
              </Layout>
            }
          />
          <Route path="/room/:roomId" element={<RoomPage />} />
          <Route path="/play/:roomId" element={<RoomPage playing />} />
          <Route path="/result/:roomId" element={<ResultsPage />} />
          <Route path="/share/:roomId" element={<ResultsPage publicView />} />
          <Route
            path="*"
            element={
              <Layout>
                <div className="narrow-page">
                  <h1>{t("这里还没有故事")}</h1>
                  <Link className="button primary" to="/">
                    {t("回到首页")} <ArrowRight size={18} />
                  </Link>
                </div>
              </Layout>
            }
          />
        </Routes>
      </Suspense>
      {loginOpen && <LoginModal />}
    </>
  );
}
