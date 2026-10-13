import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { CalendarDays, LoaderCircle, RotateCcw, Trash2 } from "lucide-react";
import { api, messageOf, type GameMode } from "./api";
import { useAccount, useAccountText } from "./Account";
import { useLanguage, useT } from "./i18n";
import { MODE_LABELS } from "./modeLabels";
import {
  GAME_TABS,
  TAB_LABELS,
  gamePage,
  type GameTab,
} from "./gameNavigation";
import { PageBack } from "./PageBack";
import {
  HistoryRemovalDialog,
  skipHistoryReminder,
  rememberHistoryReminder,
} from "./HistoryRemovalDialog";
import { useMyGamesText } from "./myGamesContent";
import "./myGames.css";

interface TrashRecord {
  record_id: string;
  section: GameTab;
  title: string;
  game_mode: GameMode;
  removed_at: string;
}
interface TrashData {
  records: TrashRecord[];
  total: number;
  has_more: boolean;
}
export function TrashPage() {
  const { user, loading } = useAccount();
  const t = useMyGamesText();
  const at = useAccountText();
  const ui = useT();
  const { language } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const page = gamePage(new URLSearchParams(location.search).get("page"));
  const [reload, setReload] = useState(0);
  const [data, setData] = useState<{ key: string; value: TrashData }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const lock = useRef(false);
  const [pending, setPending] = useState<{
    record: TrashRecord;
    userId: string;
  } | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const key = `${user?.id}:${page}:${reload}`;
  const current = data?.key === key ? data.value : undefined;
  useEffect(() => {
    if (!user) return;
    let active = true;
    setError("");
    void api<TrashData>(`/me/trash?page=${page}`)
      .then((value) => {
        if (active) setData({ key, value });
      })
      .catch((e) => {
        if (active) setError(messageOf(e));
      });
    return () => {
      active = false;
    };
  }, [key]);
  useEffect(() => {
    setPending(null);
    setDeleteError("");
  }, [user?.id, location.key]);
  async function act(
    record: TrashRecord,
    action: "restore" | "delete",
    skip = false,
  ) {
    const userId = user?.id;
    if (!userId || lock.current) return;
    lock.current = true;
    setBusy(`${record.section}:${record.record_id}`);
    setError("");
    setDeleteError("");
    try {
      await api(
        `/me/history/${record.section}/${record.record_id}/${action}`,
        "POST",
      );
      if (action === "delete" && skip)
        rememberHistoryReminder(userId, "delete");
      setPending(null);
      if (current?.records.length === 1 && page > 1)
        navigate(`/me/trash${page > 2 ? `?page=${page - 1}` : ""}`, {
          replace: true,
        });
      else setReload((value) => value + 1);
    } catch (e) {
      if (action === "delete" && pending) setDeleteError(messageOf(e));
      else setError(messageOf(e));
    } finally {
      lock.current = false;
      setBusy("");
    }
  }
  function requestDelete(record: TrashRecord) {
    if (!user || lock.current) return;
    if (skipHistoryReminder(user.id, "delete")) void act(record, "delete");
    else {
      setDeleteError("");
      setPending({ record, userId: user.id });
    }
  }
  return (
    <div className="account-page history-page trash-page">
      <PageBack fallbackTo="/me" fallbackLabel={at("我的游戏")} />
      <div className="my-games-heading">
        <div>
          <span className="eyebrow">YOUR GAME RECYCLE BIN</span>
          <h1 tabIndex={-1}>
            {t("回收站")}
            {current && <small> ({current.total})</small>}
          </h1>
        </div>
      </div>
      {loading ? (
        <p>{at("正在读取记录…")}</p>
      ) : !user ? (
        <>
          <p>{t("登录后查看你的回收站。")}</p>
          <Link
            className="button primary"
            to="/login?return_to=%2Fme%2Ftrash"
            state={{ backgroundLocation: location }}
          >
            {at("登录")}
          </Link>
        </>
      ) : (
        <>
          {!current && !error && <p role="status">{at("正在读取记录…")}</p>}
          {current?.records.length === 0 && (
            <div className="panel trash-empty">
              <Trash2 size={36} aria-hidden="true" />
              <h2>{t("回收站为空")}</h2>
            </div>
          )}
          <div className="history-grid trash-grid">
            {current?.records
              .filter((record) => GAME_TABS.includes(record.section))
              .map((record) => (
                <article
                  className="panel history-card trash-card"
                  key={`${record.section}:${record.record_id}`}
                >
                  <h2>{record.title}</h2>
                  <div className="history-badges">
                    <span className="small-badge">
                      {ui(MODE_LABELS[record.game_mode])}
                    </span>
                    <span className="small-badge">
                      {at(TAB_LABELS[record.section])}
                    </span>
                  </div>
                  <p className="history-meta">
                    <CalendarDays size={14} aria-hidden="true" />
                    <time dateTime={record.removed_at}>
                      {t("移除于")}{" "}
                      {new Date(record.removed_at).toLocaleString(language, {
                        year: "numeric",
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                  </p>
                  <div className="trash-actions">
                    <button
                      type="button"
                      className="button primary"
                      disabled={Boolean(busy)}
                      onClick={() => void act(record, "restore")}
                    >
                      {busy === `${record.section}:${record.record_id}` ? (
                        <LoaderCircle size={16} className="spin" />
                      ) : (
                        <RotateCcw size={16} />
                      )}
                      {t("恢复到原栏目")}
                    </button>
                    <button
                      type="button"
                      className="text-button trash-delete"
                      disabled={Boolean(busy)}
                      onClick={() => requestDelete(record)}
                    >
                      <Trash2 size={15} />
                      {t("彻底删除")}
                    </button>
                  </div>
                </article>
              ))}
          </div>
          {current && (
            <nav className="history-pagination" aria-label={at("记录分页")}>
              <button
                className="button secondary"
                disabled={page === 1 || Boolean(busy)}
                onClick={() =>
                  navigate(`/me/trash${page > 2 ? `?page=${page - 1}` : ""}`, {
                    replace: true,
                  })
                }
              >
                {at("上一页")}
              </button>
              <span aria-live="polite">
                {t("第 {page} / {total} 页")
                  .replace("{page}", String(page))
                  .replace(
                    "{total}",
                    String(Math.max(1, Math.ceil(current.total / 12))),
                  )}
              </span>
              <button
                className="button secondary"
                disabled={!current.has_more || Boolean(busy)}
                onClick={() =>
                  navigate(`/me/trash?page=${page + 1}`, { replace: true })
                }
              >
                {at("下一页")}
              </button>
            </nav>
          )}
        </>
      )}
      {error && (
        <div className="error-note" role="alert">
          {error}
          <button
            className="button secondary"
            onClick={() => setReload((value) => value + 1)}
          >
            {at("重试")}
          </button>
        </div>
      )}
      {pending && pending.userId === user?.id && (
        <HistoryRemovalDialog
          action="delete"
          title={pending.record.title}
          section={at(TAB_LABELS[pending.record.section])}
          busy={Boolean(busy)}
          error={deleteError}
          onCancel={() => setPending(null)}
          onConfirm={(skip) => void act(pending.record, "delete", skip)}
        />
      )}
    </div>
  );
}
