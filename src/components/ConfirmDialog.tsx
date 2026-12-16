import { useCallback, useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n";

export type ConfirmResult = boolean | "skip";

type ConfirmOptions = {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  altLabel?: string;
  danger?: boolean;
  hideCancel?: boolean;
};

type Pending = ConfirmOptions & {
  resolve: (ok: ConfirmResult) => void;
};

export function useConfirm() {
  const [pending, setPending] = useState<Pending | null>(null);

  const confirm = useCallback((options: ConfirmOptions) => {
    return new Promise<ConfirmResult>((resolve) => {
      setPending({ ...options, resolve });
    });
  }, []);

  const close = useCallback(
    (ok: ConfirmResult) => {
      if (!pending) return;
      pending.resolve(ok);
      setPending(null);
    },
    [pending],
  );

  const dialog = (
    <ConfirmDialog
      open={pending != null}
      title={pending?.title ?? ""}
      message={pending?.message ?? ""}
      confirmLabel={pending?.confirmLabel}
      cancelLabel={pending?.cancelLabel}
      altLabel={pending?.altLabel}
      danger={pending?.danger}
      hideCancel={pending?.hideCancel}
      onConfirm={() => close(true)}
      onCancel={() => close(false)}
      onAlt={() => close("skip")}
    />
  );

  return { confirm, dialog } as const;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  altLabel,
  danger = true,
  busy = false,
  hideCancel = false,
  onConfirm,
  onCancel,
  onAlt,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  altLabel?: string;
  danger?: boolean;
  busy?: boolean;
  hideCancel?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  onAlt?: () => void;
}) {
  const { t } = useI18n();
  const resolvedConfirm = confirmLabel ?? t("common.delete");
  const resolvedCancel = cancelLabel ?? t("common.cancel");
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onCancel();
    }
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onCancel]);

  if (!open) return null;

  return createPortal(
    <div className="confirm-root" role="presentation">
      <button
        type="button"
        className="confirm-backdrop"
        aria-label={resolvedCancel}
        onClick={onCancel}
      />
      <div
        className="confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <h3 id={titleId} className="confirm-title">
          {title}
        </h3>
        <p className="confirm-message">{message}</p>
        <div className="confirm-actions">
          {altLabel && onAlt ? (
            <button
              type="button"
              className="confirm-alt"
              disabled={busy}
              onClick={onAlt}
            >
              {altLabel}
            </button>
          ) : null}
          {hideCancel ? null : (
          <button
            type="button"
            className="app-btn app-btn-secondary"
            disabled={busy}
            onClick={onCancel}
          >
            {resolvedCancel}
          </button>
          )}
          <button
            type="button"
            className={danger ? "app-btn app-btn-danger" : "app-btn app-btn-primary"}
            disabled={busy}
            onClick={onConfirm}
          >
            {resolvedConfirm}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
