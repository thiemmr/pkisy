import { api, type AnswerPrivacy, type GameMode } from "./api";
import type { Language } from "./i18n";

export interface GameSummary {
  title: string;
  language: Language;
  description: string;
  game_mode: GameMode;
  gameplay: string;
  answer_privacy?: AnswerPrivacy;
  tone: "funny" | "casual" | "friendly" | "chaotic" | "warm";
  question_count: number;
  min_participants: number;
  max_participants: number;
  adaptation_note: string | null;
}
export interface DraftGame {
  draft_id: string;
  summary: GameSummary;
  expires_at: number;
  draft_token: string;
  regeneration_limit?: number;
  regenerations_used?: number;
  regenerations_remaining?: number;
}
export interface GenerationWork {
  request_id: string;
  user_prompt: string;
  language: Language;
  previous_draft_id?: string;
  previous_draft_token?: string;
}
export interface SavedGame {
  id: string;
  draftRequestId: string;
  roomId?: string;
}

const keys = {
  prompt: "designer:prompt",
  work: "designer:work",
  draft: "designer:draft",
  saved: "designer:saved",
  nickname: "designer:nickname",
};
function read<T>(key: string): T | null {
  try {
    return JSON.parse(sessionStorage.getItem(key) || "null") as T | null;
  } catch {
    return null;
  }
}
export const loadDraft = () => {
  const draft = read<DraftGame>(keys.draft);
  if (draft && (!draft.draft_id || !draft.summary)) {
    // Retire the old client-held full-content draft after this upgrade.
    sessionStorage.removeItem(keys.draft);
    sessionStorage.removeItem(keys.saved);
    sessionStorage.removeItem(keys.work);
    return null;
  }
  return draft;
};
export const loadWork = () => {
  const work = read<GenerationWork>(keys.work);
  if (!work) return null;
  // Resume already-saved drafts using the unified generation contract.
  return {
    request_id: work.request_id,
    user_prompt: work.user_prompt,
    language: work.language,
    ...(work.previous_draft_id
      ? {
          previous_draft_id: work.previous_draft_id,
          previous_draft_token: work.previous_draft_token,
        }
      : {}),
  };
};
export const loadSaved = () => read<SavedGame>(keys.saved);
export const loadPrompt = () => sessionStorage.getItem(keys.prompt) || "";
export const savePrompt = (prompt: string) =>
  sessionStorage.setItem(keys.prompt, prompt);
export const loadNickname = () => sessionStorage.getItem(keys.nickname) || "";
export const saveNickname = (nickname: string) =>
  sessionStorage.setItem(keys.nickname, nickname);
export const saveGame = (game: SavedGame) =>
  sessionStorage.setItem(keys.saved, JSON.stringify(game));
export function completeDraft(draftId: string) {
  if (loadDraft()?.draft_id !== draftId) return;
  sessionStorage.removeItem(keys.draft);
  sessionStorage.removeItem(keys.saved);
  sessionStorage.removeItem(keys.work);
}
export function saveDraft(draft: DraftGame, resetSaved = true) {
  sessionStorage.setItem(keys.draft, JSON.stringify(draft));
  if (resetSaved) sessionStorage.removeItem(keys.saved);
}
export async function refreshDraft(
  draft: Pick<DraftGame, "draft_id" | "draft_token">,
  persist = true,
) {
  const updated = await api<DraftGame>(
    `/ai/games/drafts/${draft.draft_id}`,
    "GET",
    undefined,
    undefined,
    {
      headers: { Authorization: `Bearer ${draft.draft_token}` },
    },
  );
  if (persist) saveDraft(updated, false);
  return updated;
}
export function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
export function prepareGeneration(
  prompt: string,
  language: Language,
  previous?: DraftGame,
) {
  const work: GenerationWork = {
    request_id: newId(),
    user_prompt: prompt.trim(),
    language,
    ...(previous
      ? {
          previous_draft_id: previous.draft_id,
          previous_draft_token: previous.draft_token,
        }
      : {}),
  };
  savePrompt(work.user_prompt);
  sessionStorage.setItem(keys.work, JSON.stringify(work));
  return work;
}

// Share the same request across React StrictMode effect replays. The backend
// also coalesces repeated request_id values and briefly caches successful drafts.
const pending = new Map<string, Promise<DraftGame>>();
export function generateDraft(work: GenerationWork) {
  let promise = pending.get(work.request_id);
  if (!promise) {
    promise = api<DraftGame>("/ai/games/generate", "POST", work, undefined, {
      timeoutMs: 115000,
    });
    pending.set(work.request_id, promise);
    promise.then(
      () => pending.delete(work.request_id),
      () => pending.delete(work.request_id),
    );
  }
  return promise;
}
