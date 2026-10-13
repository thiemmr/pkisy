import type { ComponentType } from "react";
import type {
  Result,
  MostLikelyResultData,
  KnowsMeResultData,
  RoleTestResultData,
} from "./api";
import { MostLikelyResult } from "./MostLikelyResult";
import { AnswerPrivacyNotice } from "./AnswerPrivacyNotice";
import { KnowsMeResult, RoleTestResult } from "./ModeResults";

const renderers: Record<
  Result["game_mode"],
  ComponentType<{ result: Result }>
> = {
  most_likely: ({ result }) => (
    <MostLikelyResult result={result as MostLikelyResultData} />
  ),
  knows_me: ({ result }) => (
    <KnowsMeResult result={result as KnowsMeResultData} />
  ),
  role_test: ({ result }) => (
    <RoleTestResult result={result as RoleTestResultData} />
  ),
};
export function ResultRenderer({ result }: { result: Result }) {
  const Renderer = renderers[result.game_mode];
  return (
    <>
      <AnswerPrivacyNotice
        mode={result.game_mode}
        privacy={result.answer_privacy}
        publicView={result.public_view}
      />
      <Renderer result={result} />
    </>
  );
}
