import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../../i18n";

type Props = {
  starwarsUnlocked: boolean;
  onLockStarWars: () => void;
  onClose: () => void;
};

export function WarehouseDialog({ starwarsUnlocked, onLockStarWars, onClose }: Props) {
  const { t } = useI18n();

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div
      className="confirm-root"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <button
        type="button"
        className="confirm-backdrop"
        aria-label={t("common.close")}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="warehouse-title"
        className="relative z-[1] app-card w-full max-w-2xl overflow-hidden"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
          <h2 id="warehouse-title" className="text-lg font-semibold tracking-tight">
            {t("warehouse.title")}
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="app-icon-btn"
              title={t("warehouse.lockStarWars")}
              aria-label={t("warehouse.lockStarWars")}
              disabled={!starwarsUnlocked}
              onClick={onLockStarWars}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8">
                <rect x="5" y="11" width="14" height="9" rx="1.5" />
                <path d="M8 11V8a4 4 0 0 1 8 0v3" />
              </svg>
            </button>
            <button type="button" className="app-btn app-btn-secondary" onClick={onClose}>
              {t("common.close")}
            </button>
          </div>
        </div>
        <div className="min-h-[12rem] px-5 py-4" />
      </div>
    </div>,
    document.body,
  );
}
