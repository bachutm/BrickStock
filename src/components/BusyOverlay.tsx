import { createPortal } from "react-dom";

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
  const pct =
    total != null && total > 0
      ? Math.min(100, Math.round((Math.max(0, current ?? 0) / total) * 100))
      : null;
  return createPortal(
    <div
      className={blocking ? "api-busy-overlay" : "api-busy-dock"}
      role="status"
      aria-live="polite"
    >
      <div className="app-card w-full max-w-md p-5">
        <p className="font-medium">{title}</p>
        {detail ? <p className="app-muted mt-2 text-sm">{detail}</p> : null}
        {queueLabel ? <p className="app-muted mt-1 text-sm">{queueLabel}</p> : null}
        {etaLabel ? <p className="app-muted mt-1 text-sm">{etaLabel}</p> : null}
        {pct != null ? (
          <div className="api-progress mt-4" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <div className="api-progress-bar" style={{ width: `${pct}%` }} />
          </div>
        ) : (
          <div className="api-progress mt-4">
            <div className="api-progress-bar is-wait" />
          </div>
        )}
        {onCancel ? (
          <button
            type="button"
            className="app-btn app-btn-secondary mt-4"
            onClick={onCancel}
          >
            {cancelLabel ?? "Cancel"}
          </button>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
