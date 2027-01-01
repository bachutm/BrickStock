import { save } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import { InfoHover } from "./InfoHover";
import { StatusOk } from "./StatusOk";
import { useI18n } from "../i18n";
import { invoke } from "@tauri-apps/api/core";
import { errorMessage } from "../lib/api";
import { code39Encodable, code39Svg } from "../lib/code39";

type Props = {
  instanceNumber: string;
  sku: string;
  name?: string;
};

type CodeKind = "qr" | "barcode";

export function ItemCodes({ instanceNumber, sku, name }: Props) {
  const { t } = useI18n();
  const [qr, setQr] = useState<string | null>(null);
  const [open, setOpen] = useState<CodeKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const payload = `LW:${instanceNumber}:${sku}`;
  const barcode = code39Encodable(instanceNumber) ? code39Svg(instanceNumber) : null;

  useEffect(() => {
    let alive = true;
    void QRCode.toString(payload, {
      type: "svg",
      margin: 1,
      width: 128,
      color: { dark: "#111111", light: "#ffffff" },
    })
      .then((svg) => {
        if (alive) setQr(svg);
      })
      .catch(() => {
        if (alive) setQr(null);
      });
    return () => {
      alive = false;
    };
  }, [payload]);

  function svgFor(which: CodeKind): string | null {
    return which === "qr" ? qr : barcode;
  }

  function onPrint(which: CodeKind) {
    const title = name?.trim() || instanceNumber;
    const svg = svgFor(which);
    if (!svg) return;
    const figure =
      which === "qr"
        ? `<figure>${svg}<figcaption>${escapeHtml(t("item.qrcode"))}</figcaption></figure>`
        : `<figure>${svg}<figcaption>${escapeHtml(instanceNumber)}</figcaption></figure>`;
    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument;
    if (!doc) {
      iframe.remove();
      return;
    }
    doc.open();
    doc.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
  body{font-family:-apple-system,system-ui,sans-serif;text-align:center;padding:24px;color:#111;background:#fff}
  h1{font-size:18px;margin:0 0 4px;letter-spacing:-.02em}
  p{margin:0 0 16px;color:#6e6e73;font-size:13px}
  figure{margin:0 0 20px}
  svg{max-width:220px;height:auto}
  figcaption{font-size:12px;margin-top:6px;letter-spacing:.08em}
</style></head><body>
  <h1>${escapeHtml(title)}</h1>
  <p>${escapeHtml(instanceNumber)} · ${escapeHtml(sku)}</p>
  ${figure}
</body></html>`);
    doc.close();
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    window.setTimeout(() => iframe.remove(), 1500);
  }

  async function onDownload(which: CodeKind) {
    const svg = svgFor(which);
    if (!svg) return;
    const path = await save({
      defaultPath: `${instanceNumber}-${which}.svg`,
      filters: [{ name: "SVG", extensions: ["svg"] }],
    });
    if (!path || Array.isArray(path)) return;
    try {
      await invoke("write_text_file", { path, contents: svg });
      setNotice(t("item.downloadCodeOk"));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
      setNotice(null);
    }
  }

  const previewSvg = open ? svgFor(open) : null;

  return (
    <section>
      <h4 className="inline-flex items-center gap-1.5 font-semibold tracking-tight">
        {t("item.codes")}
        <InfoHover text={t("item.codesHint")} />
      </h4>
      <div className="mt-3 flex flex-wrap gap-4">
        {qr ? (
          <button
            type="button"
            className="rounded-xl border border-[var(--border)] bg-white p-3 text-center text-black"
            onClick={() => setOpen("qr")}
            aria-label={t("item.enlargeCode")}
          >
            <div
              className="mx-auto h-32 w-32 [&>svg]:h-full [&>svg]:w-full"
              dangerouslySetInnerHTML={{ __html: qr }}
            />
            <span className="app-muted mt-1 block text-xs">{t("item.qrcode")}</span>
          </button>
        ) : null}
        {barcode ? (
          <button
            type="button"
            className="w-[calc(100%-0.85rem)] max-w-[calc(100%-0.85rem)] rounded-xl border border-[var(--border)] bg-white p-3 text-center text-black"
            onClick={() => setOpen("barcode")}
            aria-label={t("item.enlargeCode")}
          >
            <div
              className="item-code-barcode flex max-w-full justify-center"
              dangerouslySetInnerHTML={{ __html: barcode }}
            />
            <span className="mt-1 block font-mono text-xs tracking-widest">{instanceNumber}</span>
            <span className="app-muted block text-xs">{t("item.barcode")}</span>
          </button>
        ) : (
          <p className="app-muted text-sm">{t("item.barcodeSkip")}</p>
        )}
      </div>
      {open && previewSvg
        ? createPortal(
            <div
              className="confirm-root"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) setOpen(null);
              }}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label={open === "qr" ? t("item.qrcode") : t("item.barcode")}
                className="confirm-dialog item-code-preview"
                onMouseDown={(event) => event.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-3">
                  <h3 className="font-semibold tracking-tight">
                    {open === "qr" ? t("item.qrcode") : t("item.barcode")}
                  </h3>
                  <button
                    type="button"
                    className="app-ok-close"
                    aria-label={t("common.close")}
                    onClick={() => setOpen(null)}
                  >
                    ×
                  </button>
                </div>
                <StatusOk tone="error" text={error} onClose={() => setError(null)} />
                <StatusOk text={notice} onClose={() => setNotice(null)} />
                <div
                  className={
                    open === "barcode"
                      ? "item-code-preview-svg item-code-barcode"
                      : "item-code-preview-svg"
                  }
                  dangerouslySetInnerHTML={{ __html: previewSvg }}
                />
                <p className="app-muted text-center text-sm">
                  {instanceNumber} · {sku}
                </p>
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    className="app-btn app-btn-secondary"
                    onClick={() => void onDownload(open)}
                  >
                    {t("item.downloadCode")}
                  </button>
                  <button
                    type="button"
                    className="app-btn app-btn-primary"
                    onClick={() => onPrint(open)}
                  >
                    {open === "qr" ? t("item.printQr") : t("item.printBarcode")}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </section>
  );
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
