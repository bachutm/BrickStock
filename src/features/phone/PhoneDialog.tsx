import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import { StatusOk } from "../../components/StatusOk";
import { useI18n } from "../../i18n";
import { errorMessage } from "../../lib/api";
import {
  phoneBridgeStatus,
  resetPhoneBridge,
  startPhoneBridge,
  stopPhoneBridge,
  type PhoneStatus,
} from "../../lib/phoneApi";

type Props = {
  onClose: () => void;
  onRunning?: (running: boolean) => void;
};

export function PhoneDialog({ onClose, onRunning }: Props) {
  const { t, locale } = useI18n();
  const [status, setStatus] = useState<PhoneStatus | null>(null);
  const [qr, setQr] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [hideLocalOnly, setHideLocalOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const scannerUrl = status?.urls[0] ?? "";
  const url = scannerUrl;

  useEffect(() => {
    let alive = true;
    void phoneBridgeStatus()
      .then((row) => {
        if (alive) setStatus(row);
      })
      .catch((err: unknown) => {
        if (alive) setError(errorMessage(err));
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    onRunning?.(Boolean(status?.running));
  }, [onRunning, status?.running]);

  useEffect(() => {
    if (!url) {
      setQr("");
      return;
    }
    let alive = true;
    void QRCode.toString(url, { type: "svg", margin: 1, width: 180 }).then((svg) => {
      if (alive) setQr(svg);
    });
    return () => {
      alive = false;
    };
  }, [url]);

  async function onStart() {
    setBusy(true);
    try {
      setStatus(await startPhoneBridge(locale));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onReset() {
    setBusy(true);
    try {
      const wasRunning = Boolean(status?.running);
      await resetPhoneBridge();
      setStatus(wasRunning ? await startPhoneBridge(locale) : await phoneBridgeStatus());
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onStop() {
    setBusy(true);
    try {
      setStatus(await stopPhoneBridge());
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const localOnly = url.includes("127.0.0.1");

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="phone-title"
        className="app-card w-full max-w-md overflow-hidden"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
          <h2 id="phone-title" className="text-lg font-semibold tracking-tight">
            {t("phone.title")}
          </h2>
          <button type="button" className="app-btn app-btn-secondary" onClick={onClose}>
            {t("common.close")}
          </button>
        </div>
        <div className="space-y-3 px-5 py-4 text-sm">
          <p className="app-muted">{t("phone.hint")}</p>
          <StatusOk tone="error" text={error} onClose={() => setError(null)} />
          {status?.running && url ? (
            <>
              {localOnly && !hideLocalOnly ? (
                <StatusOk
                  tone="error"
                  text={t("phone.localOnly")}
                  onClose={() => setHideLocalOnly(true)}
                />
              ) : null}
              {qr ? (
                <div
                  className="mx-auto w-fit max-w-full bg-white p-2 text-black [&_svg]:block"
                  dangerouslySetInnerHTML={{ __html: qr }}
                />
              ) : null}
              <div>
                <p className="app-muted text-xs">{t("phone.scannerLabel")}</p>
                <p className="break-all font-medium">{scannerUrl}</p>
              </div>
              <ul className="list-disc space-y-1 pl-4 app-muted">
                <li>{t("phone.scanLine")}</li>
                <li>{t("phone.saleLine")}</li>
                <li>{t("phone.photoLine")}</li>
              </ul>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="app-btn app-btn-secondary"
                  disabled={busy}
                  onClick={() => void onStop()}
                >
                  {t("phone.stop")}
                </button>
                <button
                  type="button"
                  className="app-btn app-btn-secondary"
                  disabled={busy}
                  onClick={() => void onReset()}
                >
                  {t("phone.reset")}
                </button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="app-btn app-btn-primary"
                disabled={busy}
                onClick={() => void onStart()}
              >
                {t("phone.start")}
              </button>
              <button
                type="button"
                className="app-btn app-btn-secondary"
                disabled={busy}
                onClick={() => void onReset()}
              >
                {t("phone.reset")}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
