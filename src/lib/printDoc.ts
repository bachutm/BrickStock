export function htmlDocument(title: string, body: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
  @page { size: A4; margin: 16mm; }
  html, body { margin: 0; background: #fff; color-scheme: light; }
  body { font-family: -apple-system, system-ui, sans-serif; color: #111; padding: 12px; }
  h1 { font-size: 18px; margin: 0 0 8px; letter-spacing: -0.02em; }
  .meta { color: #6e6e73; font-size: 12px; margin: 0 0 12px; line-height: 1.45; white-space: pre-wrap; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; table-layout: fixed; }
  th, td { text-align: left; padding: 5px 4px; border-bottom: 1px solid #e5e5ea; white-space: normal; overflow-wrap: anywhere; word-break: break-word; vertical-align: middle; }
  th { color: #6e6e73; font-weight: 600; font-size: 11px; }
  table.csv-doc td:nth-child(1), table.csv-doc th:nth-child(1) { width: 36px; }
  table.csv-doc td:nth-child(2), table.csv-doc th:nth-child(2) { width: 72px; }
  table.csv-doc td:nth-child(3), table.csv-doc th:nth-child(3) { width: 64px; }
  table.csv-doc td:nth-child(5), table.csv-doc th:nth-child(5) { width: 92px; }
  table.csv-doc td:nth-child(6), table.csv-doc th:nth-child(6) { width: 68px; }
  .total { margin-top: 12px; font-weight: 650; font-size: 13px; }
  h2 { font-size: 13px; margin: 14px 0 6px; }
  img.thumb { width: 28px; height: 28px; object-fit: contain; vertical-align: middle; border-radius: 4px; background: #f2f2f7; }
</style></head><body>${body}</body></html>`;
}

export function printHtmlDocument(title: string, body: string): void {
  const html = htmlDocument(title, body);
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

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
