export type GameMode = "most_likely" | "knows_me" | "role_test";
import type { Language } from "./i18n";
export interface AnswerPrivacy {
  answer_visibility: "anonymous" | "attributed" | "private";
  reveal_answers_after_completion: boolean;
  public_answer_details: boolean;
}
export interface Question {
  type:
    | "player_vote"
    | "self_choice"
    | "guess_choice"
    | "single_choice"
    | "scenario_choice";
  category?: string | null;
  options: { id: string; text: string }[];
  id: string;
  content: string;
  order: number;
}
export interface Participant {
  id: string;
  nickname: string;
  avatar_url?: string | null;
  is_host: boolean;
  status: string;
}
export interface Room {
  id: string;
  title: string;
  language: Language;
  room_code: string;
  game_mode: GameMode;
  gameplay: string;
  gameplay_translations?: Partial<Record<Language, string>>;
  answer_privacy?: AnswerPrivacy;
  mode_phase: "ANSWERING" | "SELF_ANSWER" | "GUESS_OTHER" | null;
  description?: string;
  source_type?: string;
  status:
    | "WAITING"
    | "PLAYING"
    | "CALCULATING"
    | "ANALYZING"
    | "FINISHED"
    | "CANCELLED";
  version: number;
  host_participant_id: string | null;
  participants: Participant[];
  questions: Question[];
  question_count: number;
  finished_count: number;
  min_participants: number;
  max_participants: number;
  me?: {
    id: string;
    is_host: boolean;
    status: string;
    phase_complete: boolean;
    answers: {
      question_id: string;
      target_participant_id: string | null;
      selected_option_id: string | null;
      answer_type: string;
      subject_participant_id: string | null;
    }[];
  };
}
export interface QuestionResult {
  question_id: string;
  content: string;
  winner_ids: string[];
  winner_names: string[];
  max_votes: number;
  total_votes: number;
  entropy: number;
  counts: { participant_id: string; nickname: string; votes: number }[];
}
export interface ResultBase {
  answer_privacy?: AnswerPrivacy;
  room_id: string;
  title: string;
  language: Language;
  participant_count: number;
  question_count: number;
  room_status: Room["status"];
  public_view: boolean;
  saved_to_account?: boolean;
  analysis: {
    status: "not_generated" | "pending" | "processing" | "completed" | "failed";
    analysis_version: string | null;
    error_code?: string | null;
    data: AIAnalysis | null;
  };
}
export interface MostLikelyResultData extends ResultBase {
  game_mode: "most_likely";
  summary_names: string[];
  participants: {
    participant_id: string;
    nickname: string;
    total_votes: number;
    tags: { content: string; votes: number; is_winner: boolean }[];
    won_questions: string[];
  }[];
  highest_consensus: QuestionResult;
  highest_consensus_ties: QuestionResult[];
  biggest_disagreement: QuestionResult;
  biggest_disagreement_ties: QuestionResult[];
  questions: QuestionResult[];
}
export interface KnowledgeScore {
  correct: number;
  total: number;
  ratio: number;
}
export interface KnowledgePerson {
  participant_id: string;
  nickname: string;
  subject_nickname: string;
  knowledge_of_other: KnowledgeScore;
  categories: Record<string, KnowledgeScore>;
  best_categories: string[];
  weakest_categories: string[];
}
export interface KnowledgeTopic {
  question_id: string;
  content: string;
  category: string;
  correct_count: number;
}
export interface KnowledgeCategory {
  category: string;
  directions: (KnowledgeScore & {
    participant_id: string;
    nickname: string;
    subject_nickname: string;
  })[];
}
export interface KnowsMeResultData extends ResultBase {
  game_mode: "knows_me";
  participants: KnowledgePerson[];
  categories: KnowledgeCategory[];
  mutual_matches: KnowledgeTopic[];
  mutual_misses: KnowledgeTopic[];
  one_sided_matches: KnowledgeTopic[];
  largest_gaps: KnowledgeCategory[];
  questions: (KnowledgeTopic & {
    comparisons: {
      participant_id: string;
      nickname: string;
      subject_nickname: string;
      actual_option: string;
      guessed_option: string;
      correct: boolean;
    }[];
  })[];
}
export interface ProfilePerson {
  participant_id: string;
  nickname: string;
  raw_dimensions: Record<string, number>;
  dimensions: Record<string, number>;
  top_dimensions: string[];
  lowest_dimensions: string[];
  relative_ranks: Record<string, number>;
}
export interface RoleTestResultData extends ResultBase {
  game_mode: "role_test";
  participants: ProfilePerson[];
  dimension_definitions: { id: string; name: string }[];
  dimension_ranges: Record<string, { min: number; max: number }>;
  group_patterns: {
    averages: Record<string, number>;
    highest_group_dimensions: string[];
    lowest_group_dimensions: string[];
    similar_profiles: boolean;
  };
}
export type Result =
  | MostLikelyResultData
  | KnowsMeResultData
  | RoleTestResultData;

export interface AIAnalysis {
  group_summary: { headline: string; description: string };
  participant_results: {
    participant_id: string;
    role_name: string;
    role_tagline: string;
    summary: string;
    highlights: string[];
    fun_fact?: string | null;
  }[];
  interesting_findings: { type: string; title: string; description: string }[];
  share_text: string;
}

const prefix = "most-likely:";
export const getToken = (roomId: string) =>
  localStorage.getItem(prefix + roomId);
// New room credentials are HttpOnly cookies. Read old local tokens only until
// the account bootstrap has migrated them; keep no new durable JS credential.
export const setToken = (roomId: string, _token: string) =>
  localStorage.removeItem(prefix + roomId);
export const clearToken = (roomId: string) =>
  localStorage.removeItem(prefix + roomId);
export function pendingToken(key: string) {
  let token = sessionStorage.getItem(prefix + key);
  if (!token) {
    token = [...crypto.getRandomValues(new Uint8Array(32))]
      .map((x) => x.toString(16).padStart(2, "0"))
      .join("");
    sessionStorage.setItem(prefix + key, token);
  }
  return token;
}
export const clearPendingToken = (key: string) =>
  sessionStorage.removeItem(prefix + key);
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  roomId?: string,
  options?: { timeoutMs?: number; headers?: Record<string, string> },
): Promise<T> {
  const token = roomId && getToken(roomId);
  const response = await fetch("/api" + path, {
    credentials: "same-origin",
    cache: "no-store",
    method,
    headers: {
      "Content-Type": "application/json",
      ...options?.headers,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(options?.timeoutMs ?? 15000),
  });
  const data = await response.json();
  if (!response.ok)
    throw new ApiError(
      typeof data.detail === "string" ? data.detail : "请检查输入内容后重试",
      response.status,
      response.headers.get("X-Error-Code") ?? undefined,
    );
  return data as T;
}
export const roomApi = (id: string, action = "") => `/rooms/${id}${action}`;
export const messageOf = (e: unknown) =>
  e instanceof Error
    ? e.name === "TimeoutError" || e.message === "Failed to fetch"
      ? "连接暂时不可用，请检查网络后重试"
      : e.message
    : "操作失败，请重试";
