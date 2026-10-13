import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { Gift, Search } from "lucide-react";
import { PageBack } from "./PageBack";
import { useAccount, type BillingBalance } from "./Account";
import { api, messageOf } from "./api";
import { useLanguage, useT } from "./i18n";
import { useAdminText } from "./adminContent";
import "./admin.css";

interface Recipient {
  id: string;
  email: string | null;
  nickname: string;
  status: string;
  billing: BillingBalance;
}
interface Grant {
  id: string;
  user_id: string;
  admin_user_id: string;
  kind: "games" | "plus";
  amount: number;
  reason: string;
  created_at: string;
  after_balance: BillingBalance;
}

export function AdminPage() {
  const { user, isAdmin, loading, refresh } = useAccount();
  const t = useAdminText(),
    ui = useT(),
    { language } = useLanguage();
  const location = useLocation();
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState<Recipient[]>([]);
  const [selected, setSelected] = useState<Recipient | null>(null);
  const [kind, setKind] = useState<"games" | "plus">("games");
  const [amount, setAmount] = useState("10"),
    [reason, setReason] = useState("");
  const [searching, setSearching] = useState(false),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState(""),
    [success, setSuccess] = useState<Grant | null>(null);
  const [grants, setGrants] = useState<Grant[]>([]),
    [historyError, setHistoryError] = useState("");
  const [review, setReview] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const attempt = useRef<{ signature: string; id: string } | null>(null);
  const date = (timestamp: number | null | undefined) =>
    timestamp ? new Date(timestamp * 1000).toLocaleString(language) : t("无");
  useEffect(() => {
    if (!selected || !isAdmin) return;
    let active = true;
    setGrants([]);
    setHistoryError("");
    void api<{ grants: Grant[] }>(`/admin/grants?user_id=${selected.id}`)
      .then((data) => {
        if (active) setGrants(data.grants);
      })
      .catch((e) => {
        if (active) setHistoryError(messageOf(e));
      });
    return () => {
      active = false;
    };
  }, [selected?.id, isAdmin]);
  useEffect(() => {
    if (review) dialog.current?.showModal();
    else dialog.current?.close();
  }, [review]);

  async function search(e: FormEvent) {
    e.preventDefault();
    if (searching) return;
    setSearching(true);
    setError("");
    setSuccess(null);
    setSelected(null);
    setUsers([]);
    try {
      const data = await api<{ users: Recipient[] }>(
        `/admin/users?query=${encodeURIComponent(query.trim())}`,
      );
      setUsers(data.users);
      if (data.users.length === 1) setSelected(data.users[0]);
      if (!data.users.length)
        setError(t("未找到账号，请确认用户已注册或登录。"));
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setSearching(false);
    }
  }
  function openReview(e: FormEvent) {
    e.preventDefault();
    if (!selected || busy) return;
    setError("");
    setSuccess(null);
    setReview(true);
  }
  async function grant() {
    if (!selected || busy) return;
    const body = {
      user_id: selected.id,
      kind,
      amount: Number(amount),
      reason: reason.trim(),
    };
    const signature = JSON.stringify(body);
    if (attempt.current?.signature !== signature)
      attempt.current = { signature, id: crypto.randomUUID() };
    setBusy(true);
    setError("");
    try {
      const data = await api<{ grant: Grant }>("/admin/grants", "POST", {
        ...body,
        request_id: attempt.current.id,
      });
      setSuccess(data.grant);
      setSelected({ ...selected, billing: data.grant.after_balance });
      setUsers((previous) =>
        previous.map((recipient) =>
          recipient.id === selected.id
            ? { ...recipient, billing: data.grant.after_balance }
            : recipient,
        ),
      );
      setGrants((previous) =>
        [
          data.grant,
          ...previous.filter((entry) => entry.id !== data.grant.id),
        ].slice(0, 30),
      );
      setReview(false);
      setReason("");
      attempt.current = null;
      void refresh();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  if (loading) return <div className="loading-state">{t("处理中")}</div>;
  if (!user || !isAdmin)
    return (
      <div className="narrow-page">
        <PageBack />
        <h1>{t("管理发放")}</h1>
        <p>{t(user ? "此账号没有管理权限。" : "请使用管理员账号登录。")}</p>
        {!user && (
          <Link
            className="button primary"
            state={{ backgroundLocation: location }}
            to="/login?return_to=%2Fadmin"
          >
            {ui("登录")}
          </Link>
        )}
      </div>
    );
  return (
    <div className="admin-page">
      <PageBack fallbackTo="/me" fallbackLabel={t("我的游戏")} />
      <div className="page-heading">
        <h1>
          <Gift size={30} />
          {t("管理发放")}
        </h1>
        <p>{t("给账号赠送游戏次数或 Plus 时长。")}</p>
        <Link className="button secondary" to="/admin/blog">
          {t("博客管理")}
        </Link>
      </div>
      <form className="panel admin-search" onSubmit={search}>
        <label htmlFor="admin-query">{t("邮箱或用户 ID")}</label>
        <div>
          <input
            id="admin-query"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            required
            minLength={3}
            maxLength={254}
            disabled={busy}
          />
          <button className="button secondary" disabled={searching || busy}>
            <Search size={16} />
            {t(searching ? "处理中" : "查找账号")}
          </button>
        </div>
      </form>
      {!!users.length && (
        <div className="admin-recipients">
          {users.map((recipient) => (
            <label className="panel" key={recipient.id}>
              <input
                type="radio"
                name="recipient"
                checked={selected?.id === recipient.id}
                disabled={busy}
                onChange={() => {
                  setSelected(recipient);
                  setSuccess(null);
                }}
              />
              <span>
                <strong>{recipient.nickname}</strong>
                <span>{recipient.email}</span>
                <small>{recipient.id}</small>
              </span>
            </label>
          ))}
        </div>
      )}
      {error && !review && (
        <p role="alert" className="error-note">
          {error}
        </p>
      )}
      {success && (
        <p role="status" className="admin-success">
          {t("已发放")} · {success.amount}{" "}
          {t(success.kind === "games" ? "游戏次数" : "Plus 天数")}
        </p>
      )}
      {selected && (
        <>
          <form className="panel admin-grant" onSubmit={openReview}>
            <div className="admin-balance">
              <span>
                {t("剩余次数")} <strong>{selected.billing.remaining}</strong>
              </span>
              <span>
                {t("Plus 有效期至")} {date(selected.billing.plus_until)}
              </span>
            </div>
            <div className="admin-form-row">
              <label>
                {t("发放类型")}
                <select
                  value={kind}
                  onChange={(e) => setKind(e.target.value as "games" | "plus")}
                >
                  <option value="games">{t("游戏次数")}</option>
                  <option value="plus">{t("Plus 天数")}</option>
                </select>
              </label>
              <label>
                {t("数量")}
                <input
                  type="number"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  min={1}
                  max={kind === "games" ? 10000 : 3650}
                  step={1}
                  required
                />
              </label>
            </div>
            <label>
              {t("发放原因")}
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={300}
                required
              />
            </label>
            {kind === "plus" && (
              <p className="admin-note">
                {t("赠送 Plus 到期自动结束，无自动续费。")}
              </p>
            )}
            <button
              className="button primary"
              disabled={busy || selected.status !== "ACTIVE" || !reason.trim()}
            >
              {t("确认发放")}
            </button>
          </form>
          <section className="panel admin-history">
            <h2>{t("最近发放记录")}</h2>
            {historyError && <p role="alert">{historyError}</p>}
            {!grants.length && !historyError && <p>{t("暂无发放记录")}</p>}
            {grants.map((entry) => (
              <article key={entry.id}>
                <strong>
                  {entry.amount}{" "}
                  {t(entry.kind === "games" ? "游戏次数" : "Plus 天数")}
                </strong>
                <time>
                  {new Date(entry.created_at).toLocaleString(language)}
                </time>
                <p>{entry.reason}</p>
                <small>{entry.admin_user_id}</small>
              </article>
            ))}
          </section>
          <dialog
            ref={dialog}
            className="admin-review panel"
            aria-labelledby="admin-review-title"
            onCancel={(e) => {
              if (busy) e.preventDefault();
              else setReview(false);
            }}
          >
            <h2 id="admin-review-title">{t("确认发放")}</h2>
            <p>{t("确认接收账号和数量后发放。")}</p>
            <strong>
              {selected.nickname} · {selected.email || selected.id}
            </strong>
            <small>{selected.id}</small>
            <p>
              {amount} {t(kind === "games" ? "游戏次数" : "Plus 天数")}
            </p>
            <p>{reason}</p>
            <p className="admin-note">{t("重复点击或重试不会重复到账。")}</p>
            {error && (
              <p role="alert" className="error-note">
                {error}
              </p>
            )}
            <div className="admin-review-actions">
              <button
                className="button secondary"
                disabled={busy}
                onClick={() => setReview(false)}
              >
                {t("取消")}
              </button>
              <button
                className="button primary"
                disabled={busy}
                onClick={() => void grant()}
              >
                {t(busy ? "处理中" : "确认并发放")}
              </button>
            </div>
          </dialog>
        </>
      )}
    </div>
  );
}
