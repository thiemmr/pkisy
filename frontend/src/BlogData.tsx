import { createContext } from "react";
import type { BlogPost } from "./blogContent";
import { api } from "./api";

let cached: BlogPost[] | undefined;
let expires = 0;
let pending: Promise<BlogPost[]> | undefined;
let revision = 0;

export function seedBlogPosts(posts: BlogPost[]) {
  cached = posts;
  expires = Date.now() + 30_000;
}
export function cachedBlogPosts() {
  return cached;
}
export function invalidateBlogPosts() {
  revision++;
  cached = undefined;
  expires = 0;
  pending = undefined;
}
export function loadBlogPosts(force = false): Promise<BlogPost[]> {
  if (!force && cached && Date.now() < expires) return Promise.resolve(cached);
  if (pending) return pending;
  const started = revision;
  const request = api<{ posts: BlogPost[] }>("/blog/posts")
    .then(({ posts }) => {
      if (started === revision) seedBlogPosts(posts);
      return posts;
    })
    .finally(() => {
      if (pending === request) pending = undefined;
    });
  pending = request;
  return request;
}

// Only public posts are embedded. The build uses slots to export the same React
// markup for FastAPI; runtime hydration always receives concrete post data.
export const BlogData = createContext<{
  posts?: BlogPost[];
  template?: boolean;
}>({});
