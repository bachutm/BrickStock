import type { MessageKey } from "../i18n";
import type { PurchaseDetail, PurchaseItemRow } from "../types/purchase";
import { conditionDisplay } from "./condition";
import { THUMB_PLACEHOLDER } from "./thumbPlaceholder";
import { formatDate } from "./date";
import { escapeHtml, htmlDocument } from "./printDoc";
import {
  BUILTIN_PRODUCT_TYPES,
  customProductTypeName,
  productTypeLabelKey,
} from "./productTypes";

type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function csvTypeKey(type: string | undefined): string {
  const raw = (type ?? "SET").trim() || "SET";
  return raw.toUpperCase().startsWith("CUSTOM:") ? raw : raw.toUpperCase();
}

export function csvTypeLabel(type: string, t: Translate): string {
  const key = productTypeLabelKey(type);
  if (key) return t(key);
  return customProductTypeName(type) ?? type;
}

export function groupCsvItems(
  items: PurchaseItemRow[],
): Array<{ type: string; items: PurchaseItemRow[] }> {
  const groups = new Map<string, PurchaseItemRow[]>();
  for (const item of items) {
    const type = csvTypeKey(item.productType);
    const list = groups.get(type) ?? [];
    list.push(item);
    groups.set(type, list);
  }
  const extras = [...groups.keys()]
    .filter((type) => !(BUILTIN_PRODUCT_TYPES as readonly string[]).includes(type))
    .sort((a, b) => a.localeCompare(b));
  return [...BUILTIN_PRODUCT_TYPES, ...extras]
    .filter((type) => groups.has(type))
    .map((type) => ({ type, items: groups.get(type) ?? [] }));
}

export function visibleCsvNotes(notes: string | null | undefined): string {
  if (!notes) return "";
  return notes
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("PRODUCT_IDS:") && !line.startsWith("FILE_HASH:"))
    .join(" · ");
}

function conditionText(label: string | null | undefined, t: Translate): string {
  return conditionDisplay(label, t);
}

export function csvImportDocumentBody(
  purchase: PurchaseDetail,
  title: string,
  t: Translate,
  format: (grosze: number) => string,
  images: Record<string, string>,
): string {
  const sections = groupCsvItems(purchase.items)
    .map((group) => {
      const rows = group.items
        .map((item) => {
          const src = images[item.productSku] || THUMB_PLACEHOLDER;
          const thumb = `<img class="thumb" alt="" src="${escapeHtml(src)}" onerror="this.onerror=null;this.src='${THUMB_PLACEHOLDER}'">`;
          return `<tr><td>${thumb}</td><td>${escapeHtml(item.instanceNumber || "—")}</td><td>${escapeHtml(item.productSku)}</td><td>${escapeHtml(item.productName)}</td><td>${escapeHtml(conditionText(item.conditionLabel, t))}</td><td>${escapeHtml(format(item.unitCostGrosze))}</td></tr>`;
        })
        .join("");
      return `<h2>${escapeHtml(csvTypeLabel(group.type, t))} · ${group.items.length}</h2>
      <table class="csv-doc">
        <thead><tr><th></th><th>${escapeHtml(t("field.instance"))}</th><th>${escapeHtml(t("field.sku"))}</th><th>${escapeHtml(t("field.name"))}</th><th>${escapeHtml(t("field.condition"))}</th><th>${escapeHtml(t("common.price"))}</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>`;
    })
    .join("");
  const extra = purchase.purchase.extraCostsGrosze;
  const total = purchase.purchase.itemsTotalGrosze + extra;
  const meta = [
    formatDate(purchase.purchase.purchaseDate),
    purchase.purchase.vendor ?? "",
    purchase.locationName ? `${t("field.warehouse")}: ${purchase.locationName}` : "",
    visibleCsvNotes(purchase.purchase.notes),
  ]
    .filter(Boolean)
    .join(" · ");
  return `<h1>${escapeHtml(title)}</h1>
    <p class="meta">${escapeHtml(meta)}</p>
    ${sections}
    <p class="total">${escapeHtml(format(total))}</p>`;
}

export function csvImportDocumentHtml(
  purchase: PurchaseDetail,
  title: string,
  t: Translate,
  format: (grosze: number) => string,
  images: Record<string, string>,
): string {
  return htmlDocument(title, csvImportDocumentBody(purchase, title, t, format, images));
}
