import { escapeHtml, htmlDocument, printHtmlDocument } from "../../lib/printDoc";

export type ReceiptPrintInput = {
  title: string;
  date: string;
  vendor: string;
  extra: string;
  total: string;
  skuLabel: string;
  itemLabel: string;
  nameLabel: string;
  priceLabel: string;
  meta?: string;
  lines: Array<{ sku: string; instance: string; name: string; price: string }>;
};

function receiptBody(input: ReceiptPrintInput): string {
  const rows = input.lines
    .map(
      (line) =>
        `<tr><td>${escapeHtml(line.instance)}</td><td>${escapeHtml(line.sku)}</td><td>${escapeHtml(line.name)}</td><td>${escapeHtml(line.price)}</td></tr>`,
    )
    .join("");
  return `<h1>${escapeHtml(input.title)}</h1>
  <p class="meta">${escapeHtml(input.date)} · ${escapeHtml(input.vendor)} · ${escapeHtml(input.extra)}${input.meta ? `<br>${escapeHtml(input.meta)}` : ""}</p>
  <table>
    <thead><tr><th>${escapeHtml(input.itemLabel)}</th><th>${escapeHtml(input.skuLabel)}</th><th>${escapeHtml(input.nameLabel)}</th><th>${escapeHtml(input.priceLabel)}</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <p class="total">${escapeHtml(input.total)}</p>`;
}

export function receiptDocumentHtml(input: ReceiptPrintInput): string {
  return htmlDocument(input.title, receiptBody(input));
}

export function printReceiptDocument(input: ReceiptPrintInput): void {
  printHtmlDocument(input.title, receiptBody(input));
}
