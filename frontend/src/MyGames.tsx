import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  CalendarDays,
  Clock3,
  MessageCircle,
  MoreHorizontal,
  RotateCcw,
  Trash2,
  Users,
} from "lucide-react";
import {
  api,
  clearPendingToken,
  messageOf,
  pendingToken,
  type GameMode,
  type Room,
} from "./api";
import { useAccount, useAccountText } from "./Account";
import {
  PaymentConfirmation,
  useBilling,
  isQuotaError,
  useBillingText,
  quotaMessage,
} from "./Billing";
import { useLanguage } from "./i18n";
import { MODE_LABELS } from "./modeLabels";
import { MyGamesOverview } from "./MyGamesOverview";
import {
  HistoryRemovalDialog,
  skipHistoryReminder,
  rememberHistoryReminder,
} from "./HistoryRemovalDialog";
import { PageBack } from "./PageBack";
import { useMyGamesText } from "./myGamesContent";
import "./myGames.css";
import {
  GAME_TABS,
  TAB_LABELS,
  gamePage,
  gameTab,
  gamesPath,
  readGameMemory,
  writeGameMemory,
  type GameTab,
  type GamesOrigin,
} from "./gameNavigation";

interface PlayedGame {
  room_id: string;
  participant_id: string;
  title: string;
  game_mode: GameMode;
  joined_at: string;
  room_created_at: string;
  participant_count: number;
  status: Room["status"];
  friends: string[];
  result_available: boolean;
}
interface CreatedGame {
  game_id: string;
  title: string;
  game_mode: GameMode;
  created_at: string;
  question_count: number;
  latest_room_id: string | null;
  latest_room_status: Room["status"] | null;
  latest_room_created_at: string | null;
  participant_count: number;
  result_available: boolean;
}
interface SavedResult extends PlayedGame {
  result_created_at: string;
  role: string | null;
  score: Record<string, number>;
  score_labels: Record<string, string>;
  summary: string | null;
}
interface GamesHistory {
  trash_count?: number;
  counts?: Record<GameTab, number>;
  created_total?: number;
  created: CreatedGame[];
  played: PlayedGame[];
  results: SavedResult[];
  has_more: boolean;
  has_more_by_tab: Record<GameTab, boolean>;
}

function RecordMenu({
  title,
  section,
  busy,
  remove,
}: {
  title: string;
  section: string;
  busy: boolean;
  remove: () => Promise<string | null>;
}) {
  const t = useAccountText();
  const mt = useMyGamesText();
  const { user } = useAccount();
  const [open, setOpen] = useState(false);
  const [confirmingUser, setConfirmingUser] = useState<string | null>(null);
  const [removalError, setRemovalError] = useState("");
  async function performRemoval(skipReminder: boolean) {
    const userId = user?.id;
    if (!userId || busy) return;
    const failure = await remove();
    if (failure) {
      setRemovalError(failure);
      return;
    }
    if (skipReminder) rememberHistoryReminder(userId, "trash");
    setConfirmingUser(null);
  }
  function requestRemoval() {
    if (!user || busy) return;
    setOpen(false);
    trigger.current?.focus();
    setRemovalError("");
    if (skipHistoryReminder(user.id, "trash")) {
      void performRemoval(false);
      return;
    }
    setConfirmingUser(user.id);
  }
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const item = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    item.current?.focus();
    const outside = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  return (
    <div
      className="history-menu"
      ref={container}
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget as Node)
        )
          setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <button
        type="button"
        className="history-menu-trigger"
        ref={trigger}
        aria-label={`${t("记录操作")}: ${title}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <MoreHorizontal size={20} aria-hidden="true" />
      </button>
      {open && (
        <div
          role="menu"
          className="history-menu-panel"
          aria-label={t("记录操作")}
        >
          <button
            type="button"
            role="menuitem"
            ref={item}
            disabled={busy}
            onClick={requestRemoval}
          >
            <Trash2 size={15} aria-hidden="true" /> {mt("移入回收站")}
          </button>
        </div>
      )}
      {confirmingUser && confirmingUser === user?.id && (
        <HistoryRemovalDialog
          title={title}
          section={section}
          busy={busy}
          error={removalError}
          onCancel={() => setConfirmingUser(null)}
          onConfirm={(skip) => void performRemoval(skip)}
        />
      )}
    </div>
  );
}

const STATUS_LABELS: Record<Room["status"], string> = {
  WAITING: "等待开始",
  PLAYING: "进行中",
  CALCULATING: "正在结算",
  ANALYZING: "结果已揭晓",
  FINISHED: "已完成",
  CANCELLED: "已结束",
};

export function MePage() {
  const { user, loading, billing, refresh } = useAccount();
  const bt = useBillingText();
  const { confirmReplay, open } = useBilling();
  const t = useAccountText();
  const { language } = useLanguage();
  const mt = useMyGamesText();
  const navigate = useNavigate();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const tab = gameTab(params.get("tab"));
  const page = gamePage(params.get("page"));
  const [loaded, setLoaded] = useState<Record<string, GamesHistory>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [reload, setReload] = useState(0);
  const requestKey = `${user?.id}:${page}:${reload}`;
  const data = loaded[requestKey];
  const listKey = location.state?.gamesListKey || location.key;
  const baseKey = `my-games:${user?.id}:${tab}:${page}`;
  const scrollKey = `${baseKey}:${listKey}`;
  const scrollReady = useRef(false);
  const lastScroll = useRef(0);
  const restoredKey = useRef("");
  const tabScroll = useRef<{ tab: GameTab; page: number; y: number } | null>(
    null,
  );
  const origin: GamesOrigin = { tab, page, userId: user?.id || "", listKey };
  const navState = { gamesOrigin: origin };
  const tabButtons = useRef<(HTMLButtonElement | null)[]>([]);
  const remember = () => {
    if (!scrollReady.current) return;
    lastScroll.current = window.scrollY;
    writeGameMemory(scrollKey, lastScroll.current);
    writeGameMemory(baseKey, lastScroll.current);
  };

  useEffect(() => {
    let active = true;
    if (!user) return;
    setError("");
    if (data) return;
    void api<GamesHistory>(`/me/history?page=${page}`)
      .then((value) => {
        if (active) setLoaded((cache) => ({ ...cache, [requestKey]: value }));
      })
      .catch((e) => {
        if (active) setError(messageOf(e));
      });
    return () => {
      active = false;
    };
  }, [requestKey, user?.id, page]);

  useLayoutEffect(() => {
    scrollReady.current = false;
    if (!data || !user) return;
    const key = `${scrollKey}:${location.key}:${requestKey}`;
    if (restoredKey.current !== key) {
      const switching = tabScroll.current;
      const y =
        switching?.tab === tab && switching.page === page
          ? switching.y
          : readGameMemory(scrollKey, readGameMemory(baseKey));
      tabScroll.current = null;
      if (Math.abs(window.scrollY - y) > 1)
        window.scrollTo({ top: y, behavior: "instant" });
      lastScroll.current = y;
    }
    const frame = requestAnimationFrame(() => {
      if (
        restoredKey.current !== key &&
        Math.abs(window.scrollY - lastScroll.current) > 1
      )
        window.scrollTo({ top: lastScroll.current, behavior: "instant" });
      restoredKey.current = key;
      scrollReady.current = true;
    });
    const save = () => {
      if (!scrollReady.current) return;
      lastScroll.current = window.scrollY;
      writeGameMemory(scrollKey, lastScroll.current);
      writeGameMemory(baseKey, lastScroll.current);
    };
    window.addEventListener("scroll", save, { passive: true });
    window.addEventListener("pagehide", save);
    writeGameMemory(`my-games:${user.id}:${tab}:page`, page);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", save);
      window.removeEventListener("pagehide", save);
      // Use the last captured value: the next page may already have scrolled.
      if (scrollReady.current) {
        writeGameMemory(scrollKey, lastScroll.current);
        writeGameMemory(baseKey, lastScroll.current);
      }
      scrollReady.current = false;
    };
  }, [Boolean(data), scrollKey, location.key, user?.id]);

  function switchTab(next: GameTab) {
    if (next === tab) return;
    remember();
    const savedPage = gamePage(
      String(readGameMemory(`my-games:${user?.id}:${next}:page`, 1)),
    );
    tabScroll.current = { tab: next, page: savedPage, y: window.scrollY };
    navigate(gamesPath(next, savedPage), {
      replace: true,
      state: { ...location.state, gamesListKey: listKey },
    });
  }
  function changePage(next: number) {
    remember();
    navigate(gamesPath(tab, next), {
      replace: true,
      state: { ...location.state, gamesListKey: listKey },
    });
  }
  async function removeRecord(id: string): Promise<string | null> {
    if (busy) return t("处理中");
    setBusy(id);
    setError("");
    try {
      await api(`/me/history/${tab}/${id}/hide`, "POST");
      setReload((x) => x + 1);
      return null;
    } catch (e) {
      setError(messageOf(e));
      return messageOf(e);
    } finally {
      setBusy("");
    }
  }
  async function replay(gameId: string) {
    if (busy) return;
    if (!billing?.plus_active && !(await confirmReplay())) return;
    setBusy(gameId);
    setError("");
    remember();
    try {
      const result = await api<{ room: Room }>(
        `/me/games/${gameId}/replay`,
        "POST",
        {
          request_token: pendingToken("replay:" + gameId),
        },
      );
      clearPendingToken("replay:" + gameId);
      await refresh();
      navigate(`/room/${result.room.id}`, { state: navState });
    } catch (e) {
      setError(messageOf(e));
      if (isQuotaError(e)) {
        setError(bt(quotaMessage));
        open();
      }
    } finally {
      setBusy("");
    }
  }
  const date = (value: string) =>
    new Date(value).toLocaleString(language, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  function recordLink(
    roomId: string,
    status: Room["status"] | null,
    resultAvailable: boolean,
  ) {
    const active = status === "PLAYING" || status === "CALCULATING";
    return (
      <Link
        className="button primary"
        state={navState}
        onClick={remember}
        to={`/${resultAvailable ? "result" : active ? "play" : "room"}/${roomId}`}
      >
        {t(resultAvailable ? "查看结果" : active ? "继续游戏" : "返回房间")}
      </Link>
    );
  }
  function badges(mode: GameMode, status?: Room["status"] | null) {
    return (
      <div className="history-badges">
        <span className="small-badge">{t(MODE_LABELS[mode])}</span>
        {status && (
          <span
            className={`history-status history-status-${status.toLowerCase()}`}
          >
            {t(STATUS_LABELS[status])}
          </span>
        )}
      </div>
    );
  }
  return (
    <div className="account-page history-page">
      <PageBack />
      <div className="my-games-heading">
        <div>
          <span className="eyebrow">YOUR LITTLE GAME ARCHIVE</span>
          <h1>{t("我的游戏")}</h1>
          <p>{mt("记录你的游戏、默契和精彩瞬间。")}</p>
        </div>
      </div>
      {loading ? (
        <p>{t("正在读取记录…")}</p>
      ) : !user ? (
        <>
          <p>{t("登录后，在这里找回你的游戏和结果。")}</p>
          <Link
            className="button primary"
            to={`/login?return_to=${encodeURIComponent(location.pathname + location.search)}`}
            state={{ backgroundLocation: location }}
          >
            {t("登录")}
          </Link>
        </>
      ) : (
        <>
          <PaymentConfirmation />
          <MyGamesOverview />
          <div className="games-list-toolbar">
            <div
              role="tablist"
              aria-label={t("我的游戏")}
              className="history-tabs"
              onKeyDown={(event) => {
                if (
                  !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                    event.key,
                  )
                )
                  return;
                event.preventDefault();
                const current = tabButtons.current.indexOf(
                  document.activeElement as HTMLButtonElement,
                );
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? 2
                      : (current + (event.key === "ArrowRight" ? 1 : -1) + 3) %
                        3;
                tabButtons.current[next]?.focus();
              }}
            >
              {GAME_TABS.map((value, index) => (
                <button
                  type="button"
                  role="tab"
                  key={value}
                  ref={(element) => {
                    tabButtons.current[index] = element;
                  }}
                  id={`games-tab-${value}`}
                  aria-controls={`games-panel-${value}`}
                  aria-selected={tab === value}
                  aria-label={t(TAB_LABELS[value])}
                  tabIndex={tab === value ? 0 : -1}
                  onClick={() => switchTab(value)}
                >
                  {t(TAB_LABELS[value])}
                  {data?.counts && (
                    <span className="games-tab-count" aria-hidden="true">
                      ({data.counts[value]})
                    </span>
                  )}
                </button>
              ))}
            </div>
            <span className="games-sort-note">
              <Clock3 size={14} aria-hidden="true" />
              {mt("最新在前")}
            </span>
          </div>
          <div className="history-panels">
            {GAME_TABS.map((value) => (
              <section
                key={value}
                role="tabpanel"
                tabIndex={0}
                id={`games-panel-${value}`}
                aria-labelledby={`games-tab-${value}`}
                hidden={tab !== value}
                inert={tab !== value}
                className="history-section"
                aria-busy={!data && !error}
              >
                <>
                  {!data && !error && <p>{t("正在读取记录…")}</p>}
                  {data && (
                    <div className="history-grid">
                      {!(
                        value === "created"
                          ? data.created
                          : value === "joined"
                            ? data.played
                            : data.results
                      ).length && (
                        <p className="account-empty">
                          {t("这里还没有记录，和朋友开启一局吧。")}
                        </p>
                      )}
                      {value === "created" &&
                        data.created.map((game) => (
                          <article
                            className="panel history-card"
                            key={game.game_id}
                          >
                            <RecordMenu
                              title={game.title}
                              section={t(TAB_LABELS[value])}
                              busy={Boolean(busy)}
                              remove={() => removeRecord(game.game_id)}
                            />
                            <h2>{game.title}</h2>
                            {badges(game.game_mode, game.latest_room_status)}
                            <div className="history-meta">
                              <span>
                                <MessageCircle size={13} aria-hidden="true" />
                                {game.question_count} {t("个问题")}
                              </span>
                              <time dateTime={game.created_at}>
                                <CalendarDays size={13} aria-hidden="true" />
                                {date(game.created_at)}
                              </time>
                            </div>
                            <div className="history-actions">
                              <button
                                type="button"
                                className="history-replay"
                                disabled={Boolean(busy)}
                                onClick={() => void replay(game.game_id)}
                              >
                                <RotateCcw size={15} /> {t("按原题再来一局")}
                              </button>
                              {game.latest_room_id &&
                                recordLink(
                                  game.latest_room_id,
                                  game.latest_room_status,
                                  game.result_available,
                                )}
                            </div>
                          </article>
                        ))}
                      {value === "joined" &&
                        data.played.map((game) => (
                          <article
                            className="panel history-card"
                            key={game.participant_id}
                          >
                            <RecordMenu
                              title={game.title}
                              section={t(TAB_LABELS[value])}
                              busy={Boolean(busy)}
                              remove={() => removeRecord(game.participant_id)}
                            />
                            <h2>{game.title}</h2>
                            {badges(game.game_mode, game.status)}
                            <div className="history-meta">
                              <time dateTime={game.joined_at}>
                                <CalendarDays size={13} aria-hidden="true" />
                                {date(game.joined_at)}
                              </time>
                              <span>
                                <Users size={13} aria-hidden="true" />
                                {game.participant_count} {t("人参与")}
                              </span>
                            </div>
                            {game.friends.length > 0 && (
                              <p className="history-friends">
                                {game.friends.join(" · ")}
                              </p>
                            )}
                            <div className="history-actions">
                              {recordLink(
                                game.room_id,
                                game.status,
                                game.result_available,
                              )}
                            </div>
                          </article>
                        ))}
                      {value === "results" &&
                        data.results.map((game) => (
                          <article
                            className="panel history-card history-result-card"
                            key={game.participant_id}
                          >
                            <RecordMenu
                              title={game.title}
                              section={t(TAB_LABELS[value])}
                              busy={Boolean(busy)}
                              remove={() => removeRecord(game.participant_id)}
                            />
                            <h2>{game.title}</h2>
                            {badges(game.game_mode)}
                            <div className="history-meta">
                              <time dateTime={game.result_created_at}>
                                <CalendarDays size={13} aria-hidden="true" />
                                {date(game.result_created_at)}
                              </time>
                              <span>
                                <Users size={13} aria-hidden="true" />
                                {game.participant_count} {t("人参与")}
                              </span>
                            </div>
                            {game.role && (
                              <strong className="history-role">
                                {game.role}
                              </strong>
                            )}
                            {Object.keys(game.score).length > 0 && (
                              <div className="history-scores">
                                {Object.entries(game.score)
                                  .filter(
                                    ([key, number]) =>
                                      key !== "ratio" &&
                                      typeof number === "number",
                                  )
                                  .map(([key, number]) => (
                                    <span key={key}>
                                      {game.score_labels?.[key] ||
                                        t(
                                          key === "votes"
                                            ? "票"
                                            : key === "correct"
                                              ? "猜对题数"
                                              : key === "total"
                                                ? "题目数量"
                                                : key,
                                        )}{" "}
                                      <strong>{number}</strong>
                                    </span>
                                  ))}
                              </div>
                            )}
                            {game.summary && (
                              <p className="history-summary">{game.summary}</p>
                            )}
                            <div className="history-actions">
                              {recordLink(game.room_id, game.status, true)}
                            </div>
                          </article>
                        ))}
                    </div>
                  )}
                  {data && (
                    <nav
                      className="history-pagination"
                      aria-label={t("记录分页")}
                    >
                      <button
                        className="button secondary"
                        disabled={page === 1}
                        onClick={() => changePage(page - 1)}
                      >
                        {t("上一页")}
                      </button>
                      <span aria-live="polite">
                        {mt("第 {page} / {total} 页")
                          .replace("{page}", String(page))
                          .replace(
                            "{total}",
                            String(
                              Math.max(
                                1,
                                Math.ceil((data.counts?.[value] ?? 0) / 12),
                              ),
                            ),
                          )}
                      </span>
                      <button
                        className="button secondary"
                        disabled={!data.has_more_by_tab[value]}
                        onClick={() => changePage(page + 1)}
                      >
                        {t("下一页")}
                      </button>
                    </nav>
                  )}
                </>
              </section>
            ))}
          </div>
          <div className="games-list-footer">
            <Link
              className="button secondary games-trash-link"
              to="/me/trash"
              state={{ gamesListKey: listKey }}
              onClick={remember}
            >
              <Trash2 size={16} aria-hidden="true" /> {mt("回收站")}
            </Link>
          </div>
        </>
      )}
      {error && (
        <div role="alert" className="error-note">
          {error}
          {!data && user && (
            <button
              className="button secondary"
              onClick={() => setReload((x) => x + 1)}
            >
              {t("重试")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
