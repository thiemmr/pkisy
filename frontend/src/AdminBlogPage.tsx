import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { BookOpen, Trash2 } from "lucide-react";
import { useAccount } from "./Account";
import { api, messageOf } from "./api";
import { useAdminText } from "./adminContent";
import { useBlogText, type BlogPost } from "./blogContent";
import { useT } from "./i18n";
import { PageBack } from "./PageBack";
import "./admin.css";

const empty = {
  title: "",
  slug: "",
  category: "",
  description: "",
  body: "",
  theme: "yellow",
};

export function AdminBlogPage() {
  const { user, isAdmin, loading } = useAccount();
  const t = useAdminText(),
    bt = useBlogText(),
    ui = useT();
  const location = useLocation();
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [form, setForm] = useState(empty);
  const [fetching, setFetching] = useState(true);
  const [listError, setListError] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [deleting, setDeleting] = useState<BlogPost | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const attempt = useRef<{ signature: string; slug: string } | null>(null);
  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    setFetching(true);
    setListError("");
    void api<{ posts: BlogPost[] }>("/admin/blog/posts")
      .then((data) => {
        if (active) setPosts(data.posts);
      })
      .catch((e) => {
        if (active) setListError(messageOf(e));
      })
      .finally(() => {
        if (active) setFetching(false);
      });
    return () => {
      active = false;
    };
  }, [isAdmin, retry]);
  useEffect(() => {
    if (deleting) dialog.current?.showModal();
    else dialog.current?.close();
  }, [deleting]);

  async function publish(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const signature = JSON.stringify(form);
    if (attempt.current?.signature !== signature)
      attempt.current = {
        signature,
        slug: form.slug || `post-${crypto.randomUUID()}`,
      };
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const data = await api<{ post: BlogPost }>("/admin/blog/posts", "POST", {
        ...form,
        slug: attempt.current.slug,
      });
      setPosts((previous) => [
        data.post,
        ...previous.filter((post) => post.slug !== data.post.slug),
      ]);
      setForm(empty);
      attempt.current = null;
      setSuccess(t("已发布"));
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!deleting || busy) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await api(
        `/admin/blog/posts/${encodeURIComponent(deleting.slug)}`,
        "DELETE",
      );
      setPosts((previous) =>
        previous.filter((post) => post.slug !== deleting.slug),
      );
      setDeleting(null);
      setSuccess(t("已删除"));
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
        <h1>{t("博客管理")}</h1>
        <p>{t(user ? "此账号没有管理权限。" : "请使用管理员账号登录。")}</p>
        {!user && (
          <Link
            className="button primary"
            state={{ backgroundLocation: location }}
            to="/login?return_to=%2Fadmin%2Fblog"
          >
            {ui("登录")}
          </Link>
        )}
      </div>
    );

  return (
    <div className="admin-page admin-blog-page">
      <PageBack fallbackTo="/admin" fallbackLabel={t("管理发放")} />
      <div className="page-heading">
        <h1>
          <BookOpen size={30} />
          {t("博客管理")}
        </h1>
        <p>{t("发布后所有访客均可阅读。正文保留换行，按原文显示。")}</p>
      </div>
      {success && (
        <p role="status" className="admin-success">
          {success}
        </p>
      )}
      {error && !deleting && (
        <p role="alert" className="error-note">
          {error}
        </p>
      )}
      <form className="panel admin-blog-form" onSubmit={publish}>
        <h2>{t("发布博客")}</h2>
        <fieldset disabled={busy || fetching}>
          <label>
            {t("文章标题")}
            <input
              required
              maxLength={160}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
          </label>
          <label>
            {t("文章地址")}
            <input
              maxLength={100}
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              value={form.slug}
              onChange={(e) => setForm({ ...form, slug: e.target.value })}
              aria-describedby="blog-slug-help"
            />
          </label>
          <p id="blog-slug-help" className="admin-note">
            {t("留空自动生成，仅限小写字母、数字和连字符。")}
          </p>
          <div className="admin-form-row">
            <label>
              {t("分类")}
              <input
                required
                maxLength={60}
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
              />
            </label>
            <label>
              {t("卡片颜色")}
              <select
                value={form.theme}
                onChange={(e) => setForm({ ...form, theme: e.target.value })}
              >
                <option value="yellow">{t("黄色")}</option>
                <option value="pink">{t("粉色")}</option>
                <option value="blue">{t("蓝色")}</option>
              </select>
            </label>
          </div>
          <label>
            {t("摘要")}
            <textarea
              required
              maxLength={500}
              rows={3}
              value={form.description}
              onChange={(e) =>
                setForm({ ...form, description: e.target.value })
              }
            />
          </label>
          <label>
            {t("正文")}
            <textarea
              required
              maxLength={50000}
              rows={12}
              value={form.body}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
            />
          </label>
          <button
            className="button primary"
            disabled={
              ![form.title, form.category, form.description, form.body].every(
                (value) => value.trim(),
              )
            }
          >
            {t(busy ? "处理中" : "发布博客")}
          </button>
        </fieldset>
      </form>
      <section className="panel admin-blog-list">
        <h2>{t("已发布博客")}</h2>
        {fetching ? (
          <p>{t("处理中")}</p>
        ) : listError ? (
          <div>
            <p role="alert">{listError}</p>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => setRetry((value) => value + 1)}
            >
              {t("重试")}
            </button>
          </div>
        ) : (
          !posts.length && <p>{t("暂无博客")}</p>
        )}
        {posts.map((post) => (
          <article key={post.slug}>
            <div>
              <h3>{bt(post.title)}</h3>
              <p>
                {bt(post.category)} · /blog/{post.slug}
              </p>
            </div>
            <div className="admin-blog-actions">
              <Link className="button secondary" to={`/blog/${post.slug}`}>
                {t("查看文章")}
              </Link>
              <button
                className="button secondary"
                disabled={busy || fetching}
                onClick={() => {
                  setError("");
                  setSuccess("");
                  setDeleting(post);
                }}
              >
                <Trash2 size={16} />
                {t("删除博客")}
              </button>
            </div>
          </article>
        ))}
      </section>
      <dialog
        ref={dialog}
        className="admin-review panel"
        aria-labelledby="blog-delete-title"
        onCancel={(event) => {
          if (busy) event.preventDefault();
          else setDeleting(null);
        }}
      >
        <h2 id="blog-delete-title">{t("确认删除博客")}</h2>
        <p>
          <strong>{deleting && bt(deleting.title)}</strong>
        </p>
        <p>{t("删除后文章将立即从公开博客中移除，无法恢复。")}</p>
        {error && (
          <p role="alert" className="error-note">
            {error}
          </p>
        )}
        <div className="admin-review-actions">
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => setDeleting(null)}
          >
            {t("取消")}
          </button>
          <button
            className="button primary"
            disabled={busy}
            onClick={() => void remove()}
          >
            {t(busy ? "处理中" : "确认删除")}
          </button>
        </div>
      </dialog>
    </div>
  );
}
