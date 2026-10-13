import { useEffect, useRef } from "react";
import { LoaderCircle, TriangleAlert } from "lucide-react";
import { useT } from "./i18n";
import "./hostLeave.css";

export function HostLeaveDialog({
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  busy: boolean;
  error: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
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
        if (opener?.isConnected && !document.querySelector("dialog[open]"))
          opener.focus();
      });
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="host-leave-dialog"
      aria-labelledby="host-leave-title"
      aria-describedby="host-leave-description"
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
      <span className="host-leave-icon" aria-hidden="true">
        <TriangleAlert size={32} strokeWidth={1.8} />
      </span>
      <h2 id="host-leave-title">{t("结束所有人的游戏？")}</h2>
      <p id="host-leave-description">
        {t(
          "你是这局的房主。离开后，所有玩家的游戏都会结束，无法继续。确定要离开吗？",
        )}
      </p>
      <p className="host-leave-note">
        {t("已使用的局数不会退还，游戏记录会保留。")}
      </p>
      {error && (
        <div className="error-note" role="alert">
          {error}
        </div>
      )}
      <div className="host-leave-actions">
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
          className="button host-leave-confirm"
          disabled={busy}
          onClick={onConfirm}
        >
          {busy ? <LoaderCircle size={18} className="spin" /> : t("离开游戏")}
        </button>
      </div>
    </dialog>
  );
}
