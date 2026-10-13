import { useEffect, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  MessageCircle,
  Sparkles,
  Users,
} from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { CharacterFace } from "./Avatar";
import { PageBack } from "./PageBack";
import { blogUi, useBlogText, type BlogPost } from "./blogContent";
import { api, messageOf } from "./api";
import { useAdminText } from "./adminContent";
import "./blog.css";

function BlogCard({ post }: { post: BlogPost }) {
  const t = useBlogText();
  const Icon = { yellow: Sparkles, pink: Users, blue: MessageCircle }[
    post.theme
  ];
  return (
    <article className={`blog-card blog-${post.theme}`}>
      <div className="blog-card-art" aria-hidden="true">
        <Icon size={42} strokeWidth={1.5} />
        <CharacterFace index={{ yellow: 5, pink: 2, blue: 0 }[post.theme]} />
      </div>
      <span className="blog-category">{t(post.category)}</span>
      <h2>
        <Link to={`/blog/${post.slug}`}>{t(post.title)}</Link>
      </h2>
      <p>{t(post.description)}</p>
      <Link
        className="blog-read"
        to={`/blog/${post.slug}`}
        aria-label={`${t(blogUi.read)}: ${t(post.title)}`}
      >
        {t(blogUi.read)} <ArrowRight size={18} />
      </Link>
    </article>
  );
}

function BlogCta() {
  const t = useBlogText();
  return (
    <section className="blog-cta">
      <h2>{t(blogUi.cta)}</h2>
      <Link className="button primary" to="/app">
        {t(blogUi.start)} <ArrowRight size={18} />
      </Link>
    </section>
  );
}

export function BlogPage({ detail = false }: { detail?: boolean }) {
  const { slug } = useParams();
  const t = useBlogText();
  const at = useAdminText();
  const [blogPosts, setPosts] = useState<BlogPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void api<{ posts: BlogPost[] }>("/blog/posts")
      .then((data) => {
        if (active) setPosts(data.posts);
      })
      .catch((e) => {
        if (active) setError(messageOf(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug, detail, retry]);
  const post = detail
    ? blogPosts.find((entry) => entry.slug === slug)
    : undefined;
  const title = detail ? t(post?.title ?? blogUi.missing) : t(blogUi.label);
  useEffect(() => {
    const previous = document.title;
    document.title = `${title} | Piksy`;
    return () => {
      document.title = previous;
    };
  }, [title]);
  if (loading) return <div className="loading-state">{at("处理中")}</div>;
  if (error)
    return (
      <div className="blog-page">
        <PageBack fallbackTo="/blog" />
        <p role="alert">{error}</p>
        <button
          className="button secondary"
          onClick={() => setRetry((value) => value + 1)}
        >
          {at("重试")}
        </button>
      </div>
    );
  if (detail && !post) {
    return (
      <div className="blog-page blog-missing">
        <h1>{t(blogUi.missing)}</h1>
        <PageBack
          className="button secondary"
          fallbackTo="/blog"
          fallbackLabel={t(blogUi.back)}
        />
      </div>
    );
  }
  return (
    <div className="blog-page">
      <PageBack
        fallbackTo={detail ? "/blog" : "/"}
        fallbackLabel={detail ? t(blogUi.back) : undefined}
      />
      {post ? (
        <>
          <article className="blog-article">
            <header className="blog-article-heading">
              <span className={`blog-category blog-${post.theme}`}>
                {t(post.category)}
              </span>
              <h1>{t(post.title)}</h1>
              <p>{t(post.description)}</p>
            </header>
            <div className="blog-prose">
              {post.sections.map((section, index) => (
                <section key={index}>
                  {t(section.title) && <h2>{t(section.title)}</h2>}
                  <p>{t(section.body)}</p>
                </section>
              ))}
              {post.example && (
                <aside className="blog-example">
                  <h2>{t(blogUi.example)}</h2>
                  <blockquote>{t(post.example)}</blockquote>
                </aside>
              )}
            </div>
          </article>
          <BlogCta />
          <section aria-labelledby="blog-related-title">
            <h2 id="blog-related-title" className="blog-section-title">
              {t(blogUi.more)}
            </h2>
            <div className="blog-grid blog-related">
              {blogPosts
                .filter((entry) => entry.slug !== post.slug)
                .map((entry) => (
                  <BlogCard key={entry.slug} post={entry} />
                ))}
            </div>
          </section>
        </>
      ) : (
        <>
          <section className="blog-hero" aria-labelledby="blog-title">
            <div>
              <span className="blog-eyebrow">
                <BookOpen size={18} />
                Piksy {t(blogUi.label)}
              </span>
              <h1 id="blog-title">{t(blogUi.title)}</h1>
              <p>{t(blogUi.intro)}</p>
            </div>
            <div className="blog-cast" aria-hidden="true">
              {[0, 2, 5].map((index) => (
                <CharacterFace key={index} index={index} />
              ))}
            </div>
          </section>
          <div className="blog-grid">
            {blogPosts.map((entry) => (
              <BlogCard key={entry.slug} post={entry} />
            ))}
          </div>
          {!blogPosts.length && <p>{at("暂无博客")}</p>}
          <BlogCta />
        </>
      )}
    </div>
  );
}
