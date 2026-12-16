import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { useI18n } from "../i18n";
import { code39Encodable, code39Svg } from "../lib/code39";

type Props = {
  instanceNumber: string;
  sku: string;
  name?: string;
};

export function ItemCodes({ instanceNumber, sku, name }: Props) {
  const { t } = useI18n();
  const [qr, setQr] = useState<string | null>(null);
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

  function onPrint(which: "qr" | "barcode") {
    const title = name?.trim() || instanceNumber;
    const figure =
      which === "qr"
        ? qr
          ? `<figure>${qr}<figcaption>${escapeHtml(t("item.qrcode"))}</figcaption></figure>`
          : ""
        : barcode
          ? `<figure>${barcode}<figcaption>${escapeHtml(instanceNumber)}</figcaption></figure>`
          : "";
    if (!figure) return;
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

  return (
    <section>
      <div className="flex items-center justify-between gap-3">
        <h4 className="font-semibold tracking-tight">{t("item.codes")}</h4>
        <div className="flex flex-wrap gap-3">
          {qr ? (
            <button
              type="button"
              className="text-[var(--accent)] hover:underline"
              onClick={() => onPrint("qr")}
            >
              {t("item.printQr")}
            </button>
          ) : null}
          {barcode ? (
            <button
              type="button"
              className="text-[var(--accent)] hover:underline"
              onClick={() => onPrint("barcode")}
            >
              {t("item.printBarcode")}
            </button>
          ) : null}
        </div>
      </div>
      <p className="app-muted mt-1 text-sm">{t("item.codesHint")}</p>
      <div className="mt-3 flex flex-wrap gap-4">
        {qr ? (
          <figure className="rounded-xl border border-[var(--border)] bg-white p-3 text-center text-black">
            <div
              className="mx-auto h-32 w-32 [&>svg]:h-full [&>svg]:w-full"
              dangerouslySetInnerHTML={{ __html: qr }}
            />
            <figcaption className="app-muted mt-1 text-xs">{t("item.qrcode")}</figcaption>
          </figure>
        ) : null}
        {barcode ? (
          <figure className="rounded-xl border border-[var(--border)] bg-white p-3 text-center text-black">
            <div
              className="flex justify-center overflow-x-auto"
              dangerouslySetInnerHTML={{ __html: barcode }}
            />
            <figcaption className="mt-1 font-mono text-xs tracking-widest">
              {instanceNumber}
            </figcaption>
            <figcaption className="app-muted text-xs">{t("item.barcode")}</figcaption>
          </figure>
        ) : (
          <p className="app-muted text-sm">{t("item.barcodeSkip")}</p>
        )}
      </div>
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
