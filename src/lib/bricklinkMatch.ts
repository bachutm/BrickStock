import type { InventoryItem } from "../types/inventory";
import type { BricklinkOrderItem, BricklinkStoreItem } from "./bricklinkApi";

/** Fill of store-rating brick `index` (0..4). Each brick is 20%; 100% fills all five. */
export function storeBrickFill(pct: number, index: number): number {
  return Math.min(1, Math.max(0, pct / 20 - index));
}

export function skuKey(sku: string): string {
  const value = sku.trim().toLowerCase();
  return value.endsWith("-1") ? value.slice(0, -2) : value;
}

export function conditionIsUsed(label: string | null | undefined): boolean {
  const lower = (label ?? "").trim().toLowerCase();
  if (!lower) return false;
  if (
    lower.includes("zafoli") ||
    lower.includes("sealed") ||
    lower === "new" ||
    lower === "nowy" ||
    lower === "n"
  ) {
    return false;
  }
  return (
    lower.includes("używ") ||
    lower.includes("uzyw") ||
    lower.includes("used") ||
    lower.includes("złoż") ||
    lower.includes("zloz") ||
    lower.includes("zbudow") ||
    lower.includes("built") ||
    lower.includes("complete") ||
    lower.includes("incomplete") ||
    lower === "u"
  );
}

export function orderDate(iso: string): string {
  const day = iso.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : new Date().toISOString().slice(0, 10);
}

const SKIP_PLACED_STATUS = new Set(["CANCELLED", "PURGED"]);

export function placedOrdersToImport(
  orders: { orderId: string; status: string }[],
  imported: string[],
): string[] {
  const done = new Set(imported);
  return orders
    .filter((order) => !done.has(`out:${order.orderId}`))
    .filter((order) => !SKIP_PLACED_STATUS.has(order.status.trim().toUpperCase()))
    .map((order) => order.orderId);
}

export function pickStockCopies(
  stock: InventoryItem[],
  line: BricklinkOrderItem,
  taken: Set<number>,
): InventoryItem[] {
  const wantUsed = line.newOrUsed.toUpperCase() === "U";
  const key = skuKey(line.sku);
  const matches = stock.filter(
    (item) =>
      item.status === "IN_STOCK" &&
      !taken.has(item.id) &&
      skuKey(item.productSku) === key &&
      conditionIsUsed(item.conditionLabel) === wantUsed,
  );
  return matches.slice(0, Math.max(1, line.quantity));
}

export type StoreCompareRow = {
  key: string;
  sku: string;
  name: string;
  productType: string;
  used: boolean;
  localQty: number;
  storeQty: number;
  storeId: number | null;
  storePriceGrosze: number | null;
  localPriceGrosze: number | null;
  conditionLabel: string | null;
  copies: InventoryItem[];
};

export function compareStore(
  stock: InventoryItem[],
  store: BricklinkStoreItem[],
): StoreCompareRow[] {
  const rows = new Map<string, StoreCompareRow>();
  for (const item of stock) {
    if (item.status !== "IN_STOCK") continue;
    const used = conditionIsUsed(item.conditionLabel);
    const key = `${skuKey(item.productSku)}:${item.productType}:${used ? "U" : "N"}`;
    const current = rows.get(key);
    if (current) {
      current.localQty += 1;
      current.copies.push(item);
      if ((item.marketValueGrosze ?? 0) > (current.localPriceGrosze ?? 0)) {
        current.localPriceGrosze = item.marketValueGrosze;
      }
      continue;
    }
    rows.set(key, {
      key,
      sku: item.productSku,
      name: item.productName,
      productType: item.productType,
      used,
      localQty: 1,
      storeQty: 0,
      storeId: null,
      storePriceGrosze: null,
      localPriceGrosze: item.marketValueGrosze || item.blValueGrosze || null,
      conditionLabel: item.conditionLabel,
      copies: [item],
    });
  }
  for (const lot of store) {
    const used = lot.newOrUsed.toUpperCase() === "U";
    const key = `${skuKey(lot.sku)}:${lot.productType}:${used ? "U" : "N"}`;
    const current = rows.get(key);
    if (current) {
      current.storeQty += lot.quantity;
      if (current.storeId == null) {
        current.storeId = lot.inventoryId;
        current.storePriceGrosze = lot.unitPriceGrosze;
      }
      continue;
    }
    rows.set(key, {
      key,
      sku: lot.sku,
      name: lot.name,
      productType: lot.productType,
      used,
      localQty: 0,
      storeQty: lot.quantity,
      storeId: lot.inventoryId,
      storePriceGrosze: lot.unitPriceGrosze,
      localPriceGrosze: null,
      conditionLabel: used ? "Used" : "New",
      copies: [],
    });
  }
  return [...rows.values()].sort((a, b) => a.sku.localeCompare(b.sku, undefined, { sensitivity: "base" }));
}

export function storeBuyGrosze(copies: { purchasePriceGrosze: number }[]): number | null {
  if (copies.length === 0) return null;
  const sum = copies.reduce((total, copy) => total + copy.purchasePriceGrosze, 0);
  return Math.round(sum / copies.length);
}

export function storeMargin(
  buyGrosze: number | null,
  sellGrosze: number | null,
): { profitGrosze: number; marginBps: number } | null {
  if (buyGrosze == null || sellGrosze == null || sellGrosze <= 0) return null;
  const profitGrosze = sellGrosze - buyGrosze;
  return { profitGrosze, marginBps: Math.round((profitGrosze * 10000) / sellGrosze) };
}

export function filterStoreRows(
  rows: StoreCompareRow[],
  query: string,
  productType: string,
  listed: "" | "yes" | "no",
  used: "" | "N" | "U",
): StoreCompareRow[] {
  const q = query.trim().toLowerCase();
  return rows.filter((row) => {
    if (q && !row.sku.toLowerCase().includes(q) && !row.name.toLowerCase().includes(q)) return false;
    if (productType && row.productType !== productType) return false;
    if (listed === "yes" && row.storeId == null) return false;
    if (listed === "no" && row.storeId != null) return false;
    if (used === "U" && !row.used) return false;
    if (used === "N" && row.used) return false;
    return true;
  });
}
