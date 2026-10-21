import { useEffect } from "react";
declare const __PUBLIC_SITE_URL__: string;

export function HomeSeo() {
  useEffect(() => {
    if (!__PUBLIC_SITE_URL__) return;
    const canonical =
      document.querySelector<HTMLLinkElement>('link[rel="canonical"]') ||
      document.createElement("link");
    canonical.rel = "canonical";
    canonical.href = `${__PUBLIC_SITE_URL__}/`;
    document.head.append(canonical);
    return () => canonical.remove();
  }, []);
  return null;
}
