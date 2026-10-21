import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLocation } from "react-router-dom";
import { MessageSquare, X, Check } from "lucide-react";
import { api, ApiError } from "./api";
import { useLanguage } from "./i18n";
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from "./support";
import "./feedback.css";

const texts: Record<string, [string, string, string]> = {
  也可以发邮件至: [
    "You can also email us at",
    "メールでのご連絡：",
    "이메일로도 의견을 보내주세요:",
  ],
  意见反馈: ["Send feedback", "フィードバック", "의견 보내기"],
  反馈内容: ["Your feedback", "内容", "의견 내용"],
  "哪里遇到了问题，或有什么建议？": [
    "What went wrong, or what could we improve?",
    "困ったことや改善してほしいことを教えてください。",
    "어떤 문제가 있었나요? 개선할 점을 알려주세요.",
  ],
  "联系邮箱（选填）": [
    "Contact email (optional)",
    "連絡先メール（任意）",
    "연락 이메일 (선택)",
  ],
  方便我们回复你: [
    "So we can reply to you",
    "返信をご希望の場合",
    "답변을 받고 싶다면 입력해주세요",
  ],
  提交反馈: ["Send feedback", "送信", "의견 제출"],
  "提交中…": ["Sending…", "送信中…", "제출 중…"],
  "反馈已收到，谢谢你！": [
    "Thanks! Your feedback has been received.",
    "ご意見ありがとうございます！",
    "의견을 받았습니다. 감사합니다!",
  ],
  关闭反馈: ["Close feedback", "閉じる", "의견 창 닫기"],
  完成: ["Done", "完了", "완료"],
  请填写反馈内容: [
    "Please enter your feedback.",
    "内容を入力してください。",
    "의견 내용을 입력해주세요.",
  ],
  "提交未完成，请重试。": [
    "Couldn't submit. Please try again.",
    "送信できませんでした。もう一度お試しください。",
    "제출하지 못했습니다. 다시 시도해주세요.",
  ],
  "提交较多，请稍后重试。": [
    "Too many submissions. Please try again later.",
    "送信回数が多すぎます。しばらくしてからお試しください。",
    "너무 많이 제출했습니다. 잠시 후 다시 시도해주세요.",
  ],
};
export function useFeedbackText() {
  const { language } = useLanguage();
  return (source: string) =>
    language === "zh-CN"
      ? source
      : texts[source]?.[{ en: 0, ja: 1, ko: 2 }[language]] || source;
}

export function openFeedback(trigger: HTMLElement | null) {
  window.dispatchEvent(
    new CustomEvent("piksy:open-feedback", { detail: trigger }),
  );
}

export function ResultFeedbackLink() {
  const t = useFeedbackText();
  return (
    <div className="result-feedback">
      <button
        type="button"
        className="result-feedback-link"
        aria-haspopup="dialog"
        onClick={(event) => openFeedback(event.currentTarget)}
      >
        <MessageSquare size={15} aria-hidden="true" />
        {t("意见反馈")}
      </button>
    </div>
  );
}

export function FeedbackDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const t = useFeedbackText();
  const { language } = useLanguage();
  const location = useLocation();
  const dialog = useRef<HTMLDialogElement>(null);
  const requestId = useRef<string | null>(null);
  const inFlight = useRef(false);
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");
  const submission = useRef<{
    message: string;
    contact_email: string | null;
    page_path: string;
    language: typeof language;
  } | null>(null);
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.current?.showModal();
    return () => {
      dialog.current?.close();
      document.body.style.overflow = previous;
    };
  }, [open]);
  function close() {
    if (success) {
      setMessage("");
      setEmail("");
      setSuccess(false);
      requestId.current = null;
      submission.current = null;
    }
    onClose();
  }
  function edited() {
    requestId.current = null;
    submission.current = null;
    setError("");
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    if (!message.trim()) {
      setError("请填写反馈内容");
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError("");
    if (!requestId.current) {
      // getRandomValues also works on a phone visiting a LAN HTTP address.
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      bytes[6] = (bytes[6] & 15) | 64;
      bytes[8] = (bytes[8] & 63) | 128;
      const hex = [...bytes]
        .map((value) => value.toString(16).padStart(2, "0"))
        .join("");
      requestId.current = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
    // A network retry reuses the same ID and payload, even after navigation.
    submission.current ||= {
      message: message.trim(),
      contact_email: email.trim() || null,
      page_path: location.pathname,
      language,
    };
    try {
      await api("/feedback", "POST", {
        request_id: requestId.current,
        ...submission.current,
      });
      setSuccess(true);
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 429
          ? "提交较多，请稍后重试。"
          : "提交未完成，请重试。",
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <dialog
      className="feedback-dialog"
      ref={dialog}
      aria-labelledby="feedback-heading"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < box.left ||
          event.clientX > box.right ||
          event.clientY < box.top ||
          event.clientY > box.bottom
        )
          close();
      }}
    >
      <button
        className="auth-close"
        type="button"
        aria-label={t("关闭反馈")}
        onClick={close}
      >
        <X size={20} />
      </button>
      <h2 id="feedback-heading">{t("意见反馈")}</h2>
      {success ? (
        <div className="feedback-success">
          <Check size={30} aria-hidden="true" />
          <p role="status">{t("反馈已收到，谢谢你！")}</p>
          <button type="button" className="button primary" onClick={close}>
            {t("完成")}
          </button>
        </div>
      ) : (
        <form onSubmit={(event) => void submit(event)}>
          <label htmlFor="feedback-message">{t("反馈内容")}</label>
          <textarea
            id="feedback-message"
            required
            maxLength={3000}
            rows={5}
            value={message}
            disabled={busy}
            placeholder={t("哪里遇到了问题，或有什么建议？")}
            onChange={(event) => {
              setMessage(event.target.value);
              edited();
            }}
          />
          <label htmlFor="feedback-email">{t("联系邮箱（选填）")}</label>
          <input
            id="feedback-email"
            type="email"
            autoComplete="email"
            maxLength={254}
            value={email}
            disabled={busy}
            placeholder={t("方便我们回复你")}
            onChange={(event) => {
              setEmail(event.target.value);
              edited();
            }}
          />
          {error && (
            <p className="error-note" role="alert">
              {t(error)}
            </p>
          )}
          <button type="submit" className="button primary" disabled={busy}>
            <MessageSquare size={16} aria-hidden="true" />
            {t(busy ? "提交中…" : "提交反馈")}
          </button>
        </form>
      )}
      <p className="feedback-contact">
        {t("也可以发邮件至")} <a href={SUPPORT_MAILTO}>{SUPPORT_EMAIL}</a>
      </p>
    </dialog>
  );
}
