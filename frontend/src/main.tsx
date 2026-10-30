import React from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { RootProviders } from "./RootProviders";
import { BlogData, seedBlogPosts } from "./BlogData";
import type { BlogPost } from "./blogContent";
import "./account.css";
import "./styles.css";
import "./designer.css";
import "./analysis.css";

const root = document.getElementById("root")!;
const prerendered = ["home", "blog", "price"].includes(
  root.dataset.prerendered || "",
);
const blogScript = document.getElementById("blog-data");
const blogPayload = blogScript
  ? JSON.parse(blogScript.textContent || "{}")
  : undefined;
const posts: BlogPost[] | undefined = blogPayload?.posts;
if (posts) seedBlogPosts(posts);
if (blogPayload) {
  document.title = blogPayload.defaultTitle;
  const description = document.querySelector<HTMLMetaElement>(
    'meta[name="description"]',
  );
  if (description) description.content = blogPayload.defaultDescription;
}
// Server head tags are owned by React effects after boot; avoid duplicate canonicals
// and keep blog metadata from leaking into subsequent application routes.
document.querySelectorAll("[data-blog-seo]").forEach((node) => node.remove());
const app = (
  <React.StrictMode>
    <BrowserRouter>
      <RootProviders prerendered={prerendered}>
        <BlogData.Provider value={{ posts }}>
          <App />
        </BlogData.Provider>
      </RootProviders>
    </BrowserRouter>
  </React.StrictMode>
);
if (prerendered) hydrateRoot(root, app);
else createRoot(root).render(app);

import "./modes.css";
import "./brand.css";
