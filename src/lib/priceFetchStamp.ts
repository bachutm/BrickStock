const KEYS = {
  wanted: "lego-warehouse-wanted-prices-at",
  inventory: "lego-warehouse-inventory-prices-at",
} as const;

export type PriceStampScope = keyof typeof KEYS;
export type PriceSource = "BrickLink" | "BrickOwl";

export type StoredPriceStamp = {
  at: string;
  source: PriceSource;
};

export function markPricesFetched(scope: PriceStampScope, source: PriceSource): void {
  const stamp: StoredPriceStamp = { at: new Date().toISOString(), source };
  localStorage.setItem(KEYS[scope], JSON.stringify(stamp));
}

export function loadPriceStamp(scope: PriceStampScope): StoredPriceStamp | null {
  const raw = localStorage.getItem(KEYS[scope]);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && "at" in parsed) {
      const at = String((parsed as { at: unknown }).at);
      const source = (parsed as { source?: unknown }).source;
      if (!at) return null;
      return {
        at,
        source: source === "BrickOwl" ? "BrickOwl" : "BrickLink",
      };
    }
  } catch {
    /* old value was a bare ISO string */
  }
  return raw.includes("T") ? { at: raw, source: "BrickLink" } : null;
}

export function loadPricesFetchedAt(scope: PriceStampScope): string | null {
  return loadPriceStamp(scope)?.at ?? null;
}

/** Ostatni znany update cen (wanted lub magazyn). */
export function lastPricesFetchedAt(): string | null {
  const stamps = [loadPricesFetchedAt("wanted"), loadPricesFetchedAt("inventory")].filter(
    (value): value is string => Boolean(value),
  );
  if (stamps.length === 0) return null;
  return stamps.reduce((a, b) => (a > b ? a : b));
}

/** true gdy brak stampu albo wiek ≥ intervalMin (minuty). interval ≤ 0 → nigdy „stale” z tego reguły. */
export function pricesAreStale(intervalMin: number, nowMs = Date.now()): boolean {
  if (intervalMin <= 0) return false;
  const last = lastPricesFetchedAt();
  if (!last) return true;
  const at = Date.parse(last);
  if (!Number.isFinite(at)) return true;
  return (nowMs - at) / 60_000 >= intervalMin;
}

export function latestRowFetchedAt(
  rows: Array<{ blPriceFetchedAt: string | null; boPriceFetchedAt: string | null }>,
): string | null {
  return stampFromRows(rows)?.at ?? null;
}

export function stampFromRows(
  rows: Array<{ blPriceFetchedAt: string | null; boPriceFetchedAt: string | null }>,
): StoredPriceStamp | null {
  let best: StoredPriceStamp | null = null;
  for (const row of rows) {
    if (row.blPriceFetchedAt && (!best || row.blPriceFetchedAt > best.at)) {
      best = { at: row.blPriceFetchedAt, source: "BrickLink" };
    }
    if (row.boPriceFetchedAt && (!best || row.boPriceFetchedAt > best.at)) {
      best = { at: row.boPriceFetchedAt, source: "BrickOwl" };
    }
  }
  return best;
}
