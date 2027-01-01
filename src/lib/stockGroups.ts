import type { InventoryItem } from "../types/inventory";

const KEY = "lego-warehouse-stock-group-sku";
const VALUATION_KEY = "lego-warehouse-valuation-group-sku";

export type StockSkuGroup = {
  item: InventoryItem;
  count: number;
  members: InventoryItem[];
};

export function groupStockBySku(items: InventoryItem[]): StockSkuGroup[] {
  const groups: StockSkuGroup[] = [];
  const index = new Map<string, StockSkuGroup>();
  for (const item of items) {
    const key = item.productSku.trim().toLowerCase();
    const existing = index.get(key);
    if (existing) {
      existing.members.push(item);
      existing.count += 1;
      continue;
    }
    const group = { item, count: 1, members: [item] };
    index.set(key, group);
    groups.push(group);
  }
  return groups;
}

export function splitGroupedGrosze(totalGrosze: number, count: number): number[] {
  const n = Math.max(1, Math.floor(count));
  const base = Math.trunc(totalGrosze / n);
  let rest = totalGrosze - base * n;
  return Array.from({ length: n }, () => {
    const extra = rest > 0 ? 1 : rest < 0 ? -1 : 0;
    rest -= extra;
    return base + extra;
  });
}

export function stockGroupSame<T>(
  members: InventoryItem[],
  read: (item: InventoryItem) => T,
): boolean {
  if (members.length <= 1) return true;
  const first = read(members[0]);
  return members.every((item) => read(item) === first);
}

export function loadStockGroupBySku(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function saveStockGroupBySku(on: boolean): void {
  localStorage.setItem(KEY, on ? "1" : "0");
}

export function loadValuationGroupBySku(): boolean {
  try {
    return localStorage.getItem(VALUATION_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveValuationGroupBySku(on: boolean): void {
  localStorage.setItem(VALUATION_KEY, on ? "1" : "0");
}
