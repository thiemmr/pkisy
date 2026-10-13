import { useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { api, messageOf, roomApi, type Result } from "./api";
import { saveDraft, savePrompt, newId, type DraftGame } from "./designerState";
import { saveShareCard } from "./shareCard";
import { useT } from "./i18n";

export function resultEvent(roomId: string, eventType: string) {
  void api(roomApi(roomId, "/events"), "POST", {
    event_id: newId(),
    event_type: eventType,
  }).catch(() => {});
}

export function AnalysisStatus({
  result,
  retry,
}: {
  result: Result;
  retry: () => Promise<void>;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const status = result.analysis.status;
  const privacyUpdated = result.analysis.error_code === "privacy_updated";
  if (status === "completed" || status === "not_generated") return null;
  return (
    <section className="panel analysis-status" aria-live="polite">
      <strong>
        {t(
          privacyUpdated
            ? "投票隐私规则已更新，旧版解说已隐藏"
            : status === "failed"
              ? "本局结果已揭晓，AI 解说这次没赶上"
              : "本局已结算，正在写你们的角色故事…",
        )}
      </strong>
      <p>
        {t(
          privacyUpdated
            ? "统计结果可以正常查看。你可以按新的匿名规则重新生成解说。"
            : status === "failed"
              ? "真实统计都在下面，可以正常查看和分享。"
              : "稍等片刻，先看看真实结果。刷新不会重复分析。",
        )}
      </p>
      {status === "failed" && !result.public_view && (
        <button
          className="button secondary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await api(
                roomApi(result.room_id, "/analysis/retry"),
                "POST",
                undefined,
                result.room_id,
              );
              await retry();
            } catch (e) {
              setError(messageOf(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          <RefreshCw size={15} />
          {t(busy ? "正在提交…" : "重新生成 AI 分析")}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

export function ResultTools({ result }: { result: Result }) {
  const t = useT();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const text = result.analysis.data?.share_text;
  return (
    <section className="panel result-tools">
      <div>
        <h2>{t("把这一局带回群聊")}</h2>
        {text && <p className="ai-share-text">{text}</p>}
      </div>
      <div className="result-tool-actions">
        <button
          className="button secondary"
          onClick={async () => {
            setError("");
            try {
              await saveShareCard(result);
            } catch (e) {
              setError(messageOf(e));
            }
          }}
        >
          <Download size={16} />
          {t("保存分享卡")}
        </button>
        <button
          className="button primary"
          disabled={busy || result.room_status !== "FINISHED"}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              const r = await api<{
                draft?: DraftGame;
                prompt?: string;
                classic_title?: string;
              }>(roomApi(result.room_id, "/remix"), "POST");
              if (r.draft) {
                saveDraft(r.draft);
                sessionStorage.setItem(
                  "remix-source:" + r.draft.draft_id,
                  result.room_id,
                );
                savePrompt(r.prompt!);
                navigate("/create/preview");
              } else {
                sessionStorage.setItem("classic:title", r.classic_title!);
                sessionStorage.setItem("classic:source", result.room_id);
                navigate("/create");
              }
            } catch (e) {
              setError(messageOf(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {t(busy ? "正在准备…" : "创建同款游戏")}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
