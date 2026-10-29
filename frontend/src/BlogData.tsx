import { createContext } from "react";
import type { BlogPost } from "./blogContent";

// Only public posts are embedded. The build uses slots to export the same React
// markup for FastAPI; runtime hydration always receives concrete post data.
export const BlogData = createContext<{
  posts?: BlogPost[];
  template?: boolean;
}>({});
