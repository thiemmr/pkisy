import { ShieldCheck } from "lucide-react";
import type { AnswerPrivacy, GameMode } from "./api";
import { useT } from "./i18n";

export function AnswerPrivacyNotice({
  mode,
  privacy,
  publicView = false,
}: {
  mode: GameMode;
  privacy?: AnswerPrivacy;
  publicView?: boolean;
}) {
  const t = useT();
  const visibility =
    privacy?.answer_visibility ||
    (
      {
        most_likely: "anonymous",
        knows_me: "attributed",
        role_test: "private",
      } as const
    )[mode];
  const text =
    visibility === "anonymous"
      ? "匿名投票，仅展示统计结果。"
      : visibility === "private"
        ? "私密作答，仅展示角色与统计结果，不公开逐题选择。"
        : publicView
          ? "公开分享仅展示成绩与总结，逐题答案仅向本局双方揭晓。"
          : "双方全部完成后，按房间昵称向彼此揭晓答案与猜测。";
  return (
    <p className="answer-privacy">
      <ShieldCheck size={16} aria-hidden="true" />
      <span>{t(text)}</span>
    </p>
  );
}
