import React from "react";
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router-dom";
import App from "./App";
import { RootProviders } from "./RootProviders";
import { BlogData } from "./BlogData";
import { BlogCard, BlogSection, BlogExample } from "./BlogPage";
import { blogUi, type BlogPost } from "./blogContent";
import { LanguageProvider } from "./i18n";

export function renderHome(location = "/") {
  return renderToString(
    <React.StrictMode>
      <StaticRouter location={location}>
        <RootProviders prerendered>
          <BlogData.Provider value={{}}>
            <App />
          </BlogData.Provider>
        </RootProviders>
      </StaticRouter>
    </React.StrictMode>,
  );
}

export function blogTemplates() {
  // Fragments must not use RootProviders: BillingProvider emits dialogs alongside
  // its children. Those belong only to the full page shell, once per document.
  const fragment = (node: React.ReactNode) =>
    renderToString(
      <StaticRouter location="/blog">
        <LanguageProvider deferPreferences>{node}</LanguageProvider>
      </StaticRouter>,
    );
  const copy = (key: string): BlogPost["title"] =>
    Array(4).fill(`__PIKSY_${key}__`) as unknown as BlogPost["title"];
  const post: BlogPost = {
    slug: "__PIKSY_SLUG__",
    theme: "yellow",
    title: copy("TITLE"),
    description: copy("DESCRIPTION"),
    category: copy("CATEGORY"),
    sections: [],
  };
  const render = (
    node: React.ReactNode,
    location = "/blog",
    posts: BlogPost[] = [],
    template = false,
  ) =>
    renderToString(
      <React.StrictMode>
        <StaticRouter location={location}>
          <RootProviders prerendered>
            <BlogData.Provider value={{ posts, template }}>
              {node}
            </BlogData.Provider>
          </RootProviders>
        </StaticRouter>
      </React.StrictMode>,
    );
  return {
    index: render(<App />, "/blog", [post], true),
    empty: render(<App />),
    missing: render(<App />, "/blog/__PIKSY_SLUG__"),
    articles: Object.fromEntries(
      (["yellow", "pink", "blue"] as const).map((theme) => [
        theme,
        render(<App />, "/blog/__PIKSY_SLUG__", [{ ...post, theme }], true),
      ]),
    ),
    cards: Object.fromEntries(
      (["yellow", "pink", "blue"] as const).map((theme) => [
        theme,
        fragment(<BlogCard post={{ ...post, theme }} />),
      ]),
    ),
    section: fragment(
      <BlogSection
        section={{
          title: copy("HEADING"),
          body: copy("BODY"),
          body_html: copy("BODY"),
        }}
      />,
    ),
    untitledSection: fragment(
      <BlogSection
        section={{
          title: ["", "", "", ""],
          body: copy("BODY"),
          body_html: copy("BODY"),
        }}
      />,
    ),
    example: fragment(<BlogExample copy={copy("EXAMPLE_BODY")} />),
    title: `${blogUi.label[0]} | Piksy`,
    description: blogUi.intro[0],
    missingTitle: `${blogUi.missing[0]} | Piksy`,
  };
}
