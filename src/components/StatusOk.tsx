import { useEffect, useRef } from "react";
import { useI18n } from "../i18n";

const AUTO_MS = 4_000;

export function StatusOk({
  text,
  onClose,
  className = "",
  tone = "ok",
  persist = false,
  autoMs = AUTO_MS,
  closeErrors = false,
}: {
  text: string | null;
  onClose: () => void;
  className?: string;
  tone?: "ok" | "error";
  persist?: boolean;
  autoMs?: number;
  closeErrors?: boolean;
}) {
  const { t } = useI18n();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!text || persist) return;
    if (tone === "error" && !closeErrors) return;
    const timer = window.setTimeout(() => closeRef.current(), autoMs);
    return () => window.clearTimeout(timer);
  }, [text, tone, persist, autoMs, closeErrors]);
  if (!text) return null;
  return (
    <p className={`${tone === "error" ? "app-error" : "app-ok"} app-ok-toast ${className}`.trim()}>
      <span>{text}</span>
      <button type="button" className="app-ok-close" aria-label={t("common.close")} onClick={onClose}>
        ×
      </button>
    </p>
  );
}
