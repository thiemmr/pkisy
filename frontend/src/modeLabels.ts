import type { GameMode, Result } from "./api";
import { translate } from "./i18n";

export const MODE_LABELS: Record<GameMode, string> = {
  most_likely: "谁最可能",
  knows_me: "谁更了解谁",
  role_test: "主题角色测试",
};
export const CATEGORY_LABELS: Record<string, string> = {
  daily_habits: "日常习惯",
  emotion: "情绪与安慰",
  preference: "个人偏好",
  food: "美食",
  travel: "旅行",
  decision: "做决定",
  social: "社交",
  future: "未来想法",
  entertainment: "休闲娱乐",
};
export function resultSummary(result: Result) {
  const t = (text: string) => translate(result.language || "zh-CN", text);
  const analysis = result.analysis.data;
  if (analysis) return analysis.group_summary.headline;
  const summaries = {
    most_likely: () =>
      result.game_mode === "most_likely"
        ? `${t("这局的默契焦点：")}${result.summary_names.join("、")}`
        : "",
    knows_me: () => t("了解是双向的，一起看看彼此的小默契"),
    role_test: () => t("不同选择，组成你们的主题团队"),
  };
  return summaries[result.game_mode]();
}
export function participantSubtitle(result: Result, pid: string) {
  const t = (text: string) => translate(result.language || "zh-CN", text);
  if (result.game_mode === "most_likely") {
    const p = result.participants.find((p) => p.participant_id === pid)!;
    return `${t("获得")} ${p.total_votes} ${t("票")} · ${p.tags[0]?.content || t("另一面留给下次发现")}`;
  }
  if (result.game_mode === "knows_me") {
    const p = result.participants.find((p) => p.participant_id === pid)!;
    return `${t("了解")} ${p.subject_nickname}：${p.knowledge_of_other.correct} / ${p.knowledge_of_other.total}`;
  }
  const p = result.participants.find((p) => p.participant_id === pid)!;
  const names = Object.fromEntries(
    result.dimension_definitions.map((d) => [d.id, d.name]),
  );
  return `${t("本局相对突出：")}${p.top_dimensions.map((d) => names[d]).join("、")}`;
}
