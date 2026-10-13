import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LoaderCircle, Trash2 } from "lucide-react";
import { useMyGamesText } from "./myGamesContent";

export type HistoryAction = "trash" | "delete";
export const historyReminderKey = (userId: string, action: HistoryAction) =>
  `piksy:history-${action}-warning:${userId}`;
export function skipHistoryReminder(userId: string, action: HistoryAction) {
  try {
    return localStorage.getItem(historyReminderKey(userId, action)) === "skip";
  } catch {
    return false;
  }
}
export function rememberHistoryReminder(userId: string, action: HistoryAction) {
  try {
    localStorage.setItem(historyReminderKey(userId, action), "skip");
  } catch {
    /* Keep reminders enabled when storage is unavailable. */
  }
}

export function HistoryRemovalDialog({
  title,
  section,
  action = "trash",
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  title: string;
  section: string;
  action?: HistoryAction;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onConfirm: (skipReminder: boolean) => void;
}) {
  const t = useMyGamesText();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const [skipReminder, setSkipReminder] = useState(false);
  useEffect(() => {
    const element = dialog.current!;
    const opener = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    element.showModal();
    cancel.current?.focus();
    return () => {
      element.close();
      document.body.style.overflow = overflow;
      requestAnimationFrame(() => {
        if (document.querySelector("dialog[open]")) return;
        if (opener?.isConnected) opener.focus();
        else
          document
            .querySelector<HTMLElement>('.history-tabs [aria-selected="true"]')
            ?.focus();
      });
    };
  }, []);
  return createPortal(
    <dialog
      ref={dialog}
      className="billing-confirm history-removal-dialog"
      aria-labelledby="history-removal-title"
      aria-describedby="history-removal-description"
      aria-busy={busy}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      onClick={(event) => {
        if (busy || event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        )
          onCancel();
      }}
    >
      <span className="history-removal-icon" aria-hidden="true">
        <Trash2 size={26} />
      </span>
      <h2 id="history-removal-title">
        {t(action === "delete" ? "永久移除此记录？" : "移入回收站？")}
      </h2>
      <p className="history-removal-record">{title}</p>
      <p id="history-removal-description">
        {t(
          action === "delete"
            ? "这条记录将永久移除，无法恢复。游戏及其他栏目中的记录不受影响。"
            : "这条记录将从「{section}」移入回收站，之后可恢复到原栏目。",
        ).replace("{section}", section)}
      </p>
      <label className="history-removal-preference">
        <input
          type="checkbox"
          checked={skipReminder}
          disabled={busy}
          onChange={(event) => setSkipReminder(event.target.checked)}
        />
        {t("不再提醒")}
      </label>
      {error && (
        <div className="error-note" role="alert">
          {error}
        </div>
      )}
      <div className="billing-actions">
        <button
          ref={cancel}
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={onCancel}
        >
          {t("取消")}
        </button>
        <button
          type="button"
          className="button primary"
          disabled={busy}
          onClick={() => onConfirm(skipReminder)}
        >
          {busy && (
            <LoaderCircle size={16} className="spin" aria-hidden="true" />
          )}
          {t(
            busy
              ? "正在处理…"
              : action === "delete"
                ? "彻底删除"
                : "移入回收站",
          )}
        </button>
      </div>
    </dialog>,
    document.body,
  );
}
