import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { PageBack } from "./PageBack";
import { useAccount, useAccountText } from "./Account";

export const GAME_TABS = ["created", "joined", "results"] as const;
export type GameTab = (typeof GAME_TABS)[number];
export const TAB_LABELS: Record<GameTab, string> = {
  created: "我创建的",
  joined: "我参与的",
  results: "我的结果",
};
export function gameTab(value: string | null): GameTab {
  return GAME_TABS.includes(value as GameTab) ? (value as GameTab) : "created";
}
export function gamePage(value: string | null) {
  const page = Number(value);
  return Number.isSafeInteger(page) && page >= 1 && page <= 10000 ? page : 1;
}
export function gamesPath(tab: GameTab, page = 1) {
  return `/me?tab=${tab}${page > 1 ? `&page=${page}` : ""}`;
}
export function readGameMemory(key: string, fallback = 0): number {
  try {
    const stored = sessionStorage.getItem(key);
    if (stored === null) return fallback;
    const value = Number(stored);
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  } catch {
    return fallback;
  }
}
export function writeGameMemory(key: string, value: number) {
  try {
    sessionStorage.setItem(key, String(value));
  } catch {
    // Storage can be disabled; navigation still works through the URL.
  }
}
export interface GamesOrigin {
  tab: GameTab;
  page: number;
  userId: string;
  listKey: string;
}
export function useGameReturn() {
  const { user } = useAccount();
  const location = useLocation();
  const origin = location.state?.gamesOrigin as GamesOrigin | undefined;
  if (
    origin &&
    user?.id === origin.userId &&
    GAME_TABS.includes(origin.tab) &&
    gamePage(String(origin.page)) === origin.page &&
    typeof origin.listKey === "string"
  ) {
    return {
      to: gamesPath(origin.tab, origin.page),
      label: {
        created: "返回我创建的",
        joined: "返回我参与的",
        results: "返回我的结果",
      }[origin.tab],
      state: { gamesListKey: origin.listKey },
    };
  }
  return {
    to: user ? "/me" : "/",
    label: user ? "我的游戏" : "返回首页",
    state: undefined,
  };
}
export function GameBack() {
  const target = useGameReturn();
  const t = useAccountText();
  return (
    <PageBack
      fallbackTo={target.to}
      fallbackState={target.state}
      fallbackLabel={t(target.label)}
    />
  );
}

// The list restores its scroll after asynchronous records have rendered.
// Disable native restoration so an early browser scroll cannot overwrite it.
export function GameNavigationScroll() {
  const location = useLocation();
  useEffect(() => {
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    return () => {
      window.history.scrollRestoration = previous;
    };
  }, []);
  useEffect(() => {
    if (
      location.pathname !== "/me" &&
      location.pathname !== "/login" &&
      location.pathname !== "/register" &&
      location.pathname !== "/reset-password" &&
      !location.hash
    )
      window.scrollTo({ top: 0, behavior: "instant" });
  }, [location.key, location.pathname, location.hash]);
  return null;
}
