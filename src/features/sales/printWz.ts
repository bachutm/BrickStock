export type WzPrintInput = {
  title: string;
  issueNumber: string;
  saleDate: string;
  instanceNumber: string;
  productName: string;
  productSku: string;
  salePrice: string;
  skuLabel: string;
  itemLabel: string;
  qtyLabel: string;
  priceLabel: string;
  buyerLabel: string;
  customerName: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  nip?: string | null;
  issuerLabel: string;
  sellerName?: string;
  sellerAddress?: string;
  sellerNip?: string;
  sellerPhone?: string;
  sellerEmail?: string;
  platformLabel: string;
  platform?: string | null;
  paymentLabel: string;
  payment?: string | null;
  shippingLabel: string;
  shipping?: string | null;
  lines?: Array<{ sku: string; instance: string; price: string }>;
  gifts?: Array<{ sku: string; instance: string }>;
  giftLabel?: string;
};

export function wzDocumentHtml(input: WzPrintInput): string {
  const buyerBits = [
    escapeHtml(input.customerName).replace(/\n/g, "<br>"),
    input.address ? escapeHtml(input.address).replace(/\n/g, "<br>") : "",
    input.nip ? `NIP ${escapeHtml(input.nip)}` : "",
    input.phone ? escapeHtml(input.phone) : "",
    input.email ? escapeHtml(input.email) : "",
  ].filter(Boolean);
  const sellerBits = [
    input.sellerName ? escapeHtml(input.sellerName) : "",
    input.sellerAddress ? escapeHtml(input.sellerAddress).replace(/\n/g, "<br>") : "",
    input.sellerNip ? `NIP ${escapeHtml(input.sellerNip)}` : "",
    input.sellerPhone ? escapeHtml(input.sellerPhone) : "",
    input.sellerEmail ? escapeHtml(input.sellerEmail) : "",
  ].filter(Boolean);
  const paid = (input.lines?.length
    ? input.lines
    : [
        {
          sku: input.productSku,
          instance: `${input.instanceNumber} — ${input.productName}`,
          price: input.salePrice,
        },
      ]
  )
    .map(
      (line) =>
        `<tr><td>${escapeHtml(line.sku)}</td><td>${escapeHtml(line.instance)}</td><td>1</td><td>${escapeHtml(line.price)}</td></tr>`,
    )
    .join("");
  const gifts = (input.gifts ?? [])
    .filter(
      (gift) =>
        !(input.lines ?? []).some(
          (line) => line.sku === gift.sku && line.instance.startsWith(gift.instance.split(" — ")[0] ?? gift.instance),
        ),
    )
    .map(
      (gift) =>
        `<tr><td>${escapeHtml(gift.sku)}</td><td>${escapeHtml(gift.instance)}</td><td>1</td><td>${escapeHtml(input.giftLabel ?? "0")}</td></tr>`,
    )
    .join("");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(input.title)} ${escapeHtml(input.issueNumber)}</title>
<style>
  @page { size: A4; margin: 16mm; }
  html, body { margin: 0; background: #fff; color-scheme: light; }
  body { font-family: -apple-system, system-ui, sans-serif; color: #111; width: 178mm; min-height: 265mm; padding: 16mm; box-sizing: border-box; }
  h1 { font-size: 20px; margin: 0 0 4px; letter-spacing: -.02em; }
  .meta { color: #6e6e73; font-size: 13px; margin: 0 0 16px; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin: 0 0 16px; font-size: 13px; line-height: 1.45; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { border: 1px solid #d2d2d7; padding: 8px 10px; text-align: left; }
  th { background: #f5f5f7; font-weight: 600; }
  .meta-row { margin: 0 0 12px; font-size: 13px; }
  .signs { display: flex; justify-content: space-between; margin-top: 48px; gap: 24px; }
  .signs div { flex: 1; border-top: 1px solid #111; padding-top: 8px; font-size: 12px; color: #6e6e73; text-align: center; }
</style></head><body>
  <h1>${escapeHtml(input.title)} ${escapeHtml(input.issueNumber)}</h1>
  <p class="meta">${escapeHtml(input.saleDate)}</p>
  <div class="grid">
    <p><strong>${escapeHtml(input.issuerLabel)}</strong><br>${sellerBits.join("<br>") || "—"}</p>
    <p><strong>${escapeHtml(input.buyerLabel)}</strong><br>${buyerBits.join("<br>")}</p>
  </div>
  <p class="meta-row">${escapeHtml(input.platformLabel)}: ${escapeHtml(input.platform || "—")} · ${escapeHtml(input.paymentLabel)}: ${escapeHtml(input.payment || "—")} · ${escapeHtml(input.shippingLabel)}: ${escapeHtml(input.shipping || "—")}</p>
  <table>
    <thead><tr><th>${escapeHtml(input.skuLabel)}</th><th>${escapeHtml(input.itemLabel)}</th><th>${escapeHtml(input.qtyLabel)}</th><th>${escapeHtml(input.priceLabel)}</th></tr></thead>
    <tbody>
      ${paid}
      ${gifts}
    </tbody>
  </table>
  <div class="signs">
    <div>${escapeHtml(input.issuerLabel)}</div>
    <div>${escapeHtml(input.buyerLabel)}</div>
  </div>
</body></html>`;
}

export function printWarehouseIssue(input: WzPrintInput): void {
  const html = wzDocumentHtml(input);
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "210mm";
  iframe.style.height = "297mm";
  iframe.style.border = "0";
  iframe.style.opacity = "0";
  iframe.style.pointerEvents = "none";
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument;
  if (!doc) {
    iframe.remove();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  iframe.contentWindow?.focus();
  iframe.contentWindow?.print();
  window.setTimeout(() => iframe.remove(), 1500);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
