export function htmlDocument(title: string, body: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
  @page { size: A4; margin: 16mm; }
  html, body { margin: 0; background: #fff; color-scheme: light; }
  body { font-family: -apple-system, system-ui, sans-serif; color: #111; padding: 16mm; }
  h1 { font-size: 20px; margin: 0 0 8px; }
  .meta { color: #6e6e73; font-size: 13px; margin: 0 0 16px; white-space: pre-wrap; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 6px 4px; border-bottom: 1px solid #ddd; }
  .total { margin-top: 16px; font-weight: 600; }
  h2 { font-size: 15px; margin: 18px 0 8px; }
  img.thumb { width: 36px; height: 36px; object-fit: contain; vertical-align: middle; }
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
