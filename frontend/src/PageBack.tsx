import { ArrowLeft } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, type To } from "react-router-dom";
import { useT } from "./i18n";

export function PageBack({
  fallbackTo = "/",
  fallbackLabel,
  fallbackState,
  className = "back-link",
}: {
  fallbackTo?: To;
  fallbackLabel?: string;
  fallbackState?: unknown;
  className?: string;
}) {
  const navigate = useNavigate();
  const t = useT();
  // Router history survives refresh; a direct visit starts at index zero.
  const [canGoBack, setCanGoBack] = useState(false);
  useEffect(() => {
    setCanGoBack(window.history.state?.idx > 0);
  });
  return (
    <Link
      className={className}
      to={fallbackTo}
      state={fallbackState}
      onClick={(event) => {
        if (
          canGoBack &&
          event.button === 0 &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.shiftKey &&
          !event.altKey
        ) {
          event.preventDefault();
          navigate(-1);
        }
      }}
    >
      <ArrowLeft size={16} aria-hidden="true" />
      {canGoBack ? t("返回上一页") : (fallbackLabel ?? t("返回首页"))}
    </Link>
  );
}
