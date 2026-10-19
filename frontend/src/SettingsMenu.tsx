import { useEffect, useRef, useState } from "react";
import { Settings, Sun, Moon, MessageSquare } from "lucide-react";
import { useLocation } from "react-router-dom";
import { LanguageSelect, useT } from "./i18n";
import { useTheme } from "./theme";
import { FeedbackDialog, openFeedback, useFeedbackText } from "./Feedback";

export function SettingsMenu() {
  const t = useT();
  const ft = useFeedbackText();
  const { theme, setTheme } = useTheme();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const feedbackTrigger = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const showFeedback = (event: Event) => {
      feedbackTrigger.current = (
        event as CustomEvent<HTMLElement | null>
      ).detail;
      setOpen(false);
      setFeedbackOpen(true);
    };
    window.addEventListener("piksy:open-feedback", showFeedback);
    return () =>
      window.removeEventListener("piksy:open-feedback", showFeedback);
  }, []);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <>
      <div className="settings-menu" ref={container}>
        <button
          ref={trigger}
          type="button"
          className="settings-button"
          aria-label={t("设置")}
          aria-expanded={open}
          aria-controls="site-settings"
          onClick={() => setOpen((value) => !value)}
        >
          <Settings size={19} aria-hidden="true" />
          <span>{t("设置")}</span>
        </button>
        <div
          id="site-settings"
          className="settings-panel"
          hidden={!open}
          onBlur={(event) => {
            if (
              event.relatedTarget &&
              !container.current?.contains(event.relatedTarget as Node)
            ) {
              setOpen(false);
            }
          }}
        >
          <h2>{t("设置")}</h2>
          <LanguageSelect />
          <fieldset className="theme-setting">
            <legend>{t("主题")}</legend>
            <div className="theme-options">
              <button
                type="button"
                aria-label={t("浅色主题")}
                aria-pressed={theme === "light"}
                onClick={() => setTheme("light")}
              >
                <Sun size={15} aria-hidden="true" /> {t("浅色")}
              </button>
              <button
                type="button"
                aria-label={t("深色主题")}
                aria-pressed={theme === "dark"}
                onClick={() => setTheme("dark")}
              >
                <Moon size={15} aria-hidden="true" /> {t("深色")}
              </button>
            </div>
          </fieldset>
          <button
            type="button"
            className="settings-feedback"
            onClick={() => {
              openFeedback(trigger.current);
            }}
          >
            <MessageSquare size={16} aria-hidden="true" />
            {ft("意见反馈")}
          </button>
        </div>
      </div>
      <FeedbackDialog
        open={feedbackOpen}
        onClose={() => {
          setFeedbackOpen(false);
          requestAnimationFrame(() => {
            const target = feedbackTrigger.current;
            if (target?.isConnected) target.focus();
            else trigger.current?.focus();
          });
        }}
      />
    </>
  );
}
