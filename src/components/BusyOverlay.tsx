import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n";
import {
  setDownloadHiddenToPanel,
  subscribeDownloadUi,
} from "../lib/downloadUi";

export function BusyOverlay({
  title,
  detail,
  current,
  total,
  etaLabel,
  queueLabel,
  blocking = true,
  onCancel,
  cancelLabel,
}: {
  title: string;
  detail?: string;
  current?: number;
  total?: number;
  etaLabel?: string;
  queueLabel?: string;
  blocking?: boolean;
  onCancel?: () => void;
  cancelLabel?: string;
}) {
  const { t } = useI18n();
  const [minimized, setMinimized] = useState(false);
  const [hidden, setHidden] = useState(false);
  useEffect(() => subscribeDownloadUi(setHidden), []);
  const dock = !blocking || minimized || hidden;
  const pct =
    total != null && total > 0
      ? Math.min(100, Math.round((Math.max(0, current ?? 0) / total) * 100))
      : null;
  if (hidden) return null;
  return createPortal(
    <div
      className={dock ? "api-busy-dock" : "api-busy-overlay"}
      role="status"
      aria-live="polite"
    >
      <div className={minimized ? "app-card api-busy-min" : "app-card w-full max-w-md p-5"}>
        <div className="api-busy-head">
          <p className="font-medium">{title}</p>
          <button
            type="button"
            className="app-btn app-btn-secondary api-busy-toggle"
            onClick={() => {
              if (minimized) {
                setMinimized(false);
                return;
              }
              setMinimized(true);
              setDownloadHiddenToPanel(true);
            }}
          >
            {minimized ? t("api.expand") : t("api.hidePanel")}
          </button>
        </div>
        {minimized ? null : detail ? <p className="app-muted mt-2 text-sm">{detail}</p> : null}
        {minimized ? null : queueLabel ? <p className="app-muted mt-1 text-sm">{queueLabel}</p> : null}
        {etaLabel ? <p className="app-muted mt-1 text-sm">{etaLabel}</p> : null}
        {pct != null ? (
          <div className={minimized ? "api-progress" : "api-progress mt-4"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <div className="api-progress-bar" style={{ width: `${pct}%` }} />
          </div>
        ) : (
          <div className={minimized ? "api-progress" : "api-progress mt-4"}>
            <div className="api-progress-bar is-wait" />
          </div>
        )}
        {onCancel ? (
          <button
            type="button"
            className="app-btn app-btn-secondary mt-4"
            onClick={onCancel}
          >
            {cancelLabel ?? t("api.cancel")}
          </button>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
