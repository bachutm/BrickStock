export type MoveCandidate = {
  id: number;
  instanceNumber: string;
  productSku: string;
  productName: string;
  locationId: number | null;
  locationName: string | null;
  conditionLabel?: string | null;
  purchasePriceGrosze?: number;
};

export type MoveMatch =
  | { status: "empty" }
  | { status: "none" }
  | { status: "many"; items: MoveCandidate[] }
  | { status: "one"; item: MoveCandidate };

export function matchMoveQuery(query: string, items: MoveCandidate[]): MoveMatch {
  const needle = query.trim().toLowerCase();
  if (!needle) return { status: "empty" };

  const byInstance = items.filter((item) => item.instanceNumber.toLowerCase() === needle);
  if (byInstance.length === 1) return { status: "one", item: byInstance[0] };

  const bySku = items.filter((item) => item.productSku.toLowerCase() === needle);
  if (bySku.length === 1) return { status: "one", item: bySku[0] };
  if (bySku.length > 1) return { status: "many", items: bySku };

  const byName = items.filter((item) => item.productName.toLowerCase() === needle);
  if (byName.length === 1) return { status: "one", item: byName[0] };
  if (byName.length > 1) return { status: "many", items: byName };

  const partial = items.filter((item) => scoreMoveQuery(needle, item) > 0);
  if (partial.length === 1) return { status: "one", item: partial[0] };
  if (partial.length > 1) return { status: "many", items: partial };
  return { status: "none" };
}

function scoreMoveQuery(needle: string, item: MoveCandidate): number {
  const instance = item.instanceNumber.toLowerCase();
  const sku = item.productSku.toLowerCase();
  const name = item.productName.toLowerCase();
  if (instance === needle) return 1;
  if (sku === needle) return 2;
  if (name === needle) return 3;
  if (instance.startsWith(needle) || sku.startsWith(needle)) return 4;
  if (name.startsWith(needle)) return 5;
  if (instance.includes(needle) || sku.includes(needle) || name.includes(needle)) {
    return 6;
  }
  return 0;
}

export function suggestMoveItems(
  query: string,
  items: MoveCandidate[],
  limit = 8,
): { items: MoveCandidate[]; total: number } {
  const needle = query.trim().toLowerCase();
  if (!needle) return { items: [], total: 0 };
  const ranked = items
    .map((item) => ({ item, score: scoreMoveQuery(needle, item) }))
    .filter((row) => row.score > 0)
    .sort(
      (a, b) =>
        a.score - b.score || a.item.instanceNumber.localeCompare(b.item.instanceNumber),
    );
  return {
    items: ranked.slice(0, limit).map((row) => row.item),
    total: ranked.length,
  };
}
