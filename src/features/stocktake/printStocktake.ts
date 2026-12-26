import type { MessageKey } from "../../i18n";
import { escapeHtml, htmlDocument, printHtmlDocument } from "../../lib/printDoc";
import type { StocktakeDetail } from "../../lib/stocktakeApi";

type TFn = (key: MessageKey, vars?: Record<string, string | number>) => string;

function stocktakeBody(
  detail: StocktakeDetail,
  t: TFn,
  format: (grosze: number) => string,
  warehouse: string,
): { title: string; body: string } {
  const title = detail.summary.docNumber ?? detail.summary.name;
  const expected = detail.counts.reduce((sum, row) => sum + row.expectedValueGrosze, 0);
  const counted = detail.counts.reduce((sum, row) => sum + (row.countedValueGrosze ?? 0), 0);
  const rows = detail.counts
    .map((row) => {
      const instances = detail.lines
        .filter((line) => line.productSku === row.sku || line.surplusSku === row.sku)
        .map((line) => {
          const state =
            line.foundState === "found"
              ? t("stocktake.found")
              : line.foundState === "surplus"
                ? t("stocktake.surplus")
                : t("stocktake.missing");
          return `${line.instanceNumber ?? "—"} · ${state}`;
        })
        .join(", ");
      return `<tr><td>${escapeHtml(row.sku)}</td><td>${escapeHtml(row.name)}</td><td>${row.expectedQty}</td><td>${row.countedQty ?? 0}</td><td>${escapeHtml(instances)}</td><td>${escapeHtml(format(row.expectedValueGrosze))}</td><td>${escapeHtml(format(row.countedValueGrosze ?? 0))}</td></tr>`;
    })
    .join("");
  return {
    title,
    body: `<h1>${escapeHtml(title)}</h1>
    <p class="meta">${escapeHtml(warehouse)} · ${escapeHtml(t("stocktake.expectedValue"))}: ${escapeHtml(format(expected))} · ${escapeHtml(t("stocktake.countedValue"))}: ${escapeHtml(format(counted))} · ${escapeHtml(t("stocktake.diffValue"))}: ${escapeHtml(format(counted - expected))}</p>
    <table>
      <thead><tr><th>${escapeHtml(t("field.sku"))}</th><th>${escapeHtml(t("field.name"))}</th><th>${escapeHtml(t("stocktake.expected"))}</th><th>${escapeHtml(t("stocktake.counted"))}</th><th>${escapeHtml(t("stocktake.instances"))}</th><th>${escapeHtml(t("stocktake.expectedValue"))}</th><th>${escapeHtml(t("stocktake.countedValue"))}</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`,
  };
}

export function stocktakeDocumentHtml(
  detail: StocktakeDetail,
  t: TFn,
  format: (grosze: number) => string,
  warehouse: string,
): string {
  const doc = stocktakeBody(detail, t, format, warehouse);
  return htmlDocument(doc.title, doc.body);
}

export function printStocktake(
  detail: StocktakeDetail,
  t: TFn,
  format: (grosze: number) => string,
  warehouse: string,
): void {
  const doc = stocktakeBody(detail, t, format, warehouse);
  printHtmlDocument(doc.title, doc.body);
}
