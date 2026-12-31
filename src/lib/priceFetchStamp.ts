export type PriceStampScope = "wanted" | "inventory";
export type PriceSource = "BrickLink" | "BrickOwl";

export type StoredPriceStamp = {
  at: string;
  source: PriceSource;
};

const KEYS: Record<PriceStampScope, Record<PriceSource, string>> = {
  wanted: {
    BrickLink: "lego-warehouse-wanted-prices-bl-at",
    BrickOwl: "lego-warehouse-wanted-prices-bo-at",
  },
  inventory: {
    BrickLink: "lego-warehouse-inventory-prices-bl-at",
    BrickOwl: "lego-warehouse-inventory-prices-bo-at",
  },
};

const LEGACY: Record<PriceStampScope, string> = {
  wanted: "lego-warehouse-wanted-prices-at",
  inventory: "lego-warehouse-inventory-prices-at",
};

function parseStamp(raw: string | null, fallback: PriceSource): StoredPriceStamp | null {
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
  return raw.includes("T") ? { at: raw, source: fallback } : null;
}

export function markPricesFetched(scope: PriceStampScope, source: PriceSource): void {
  const stamp: StoredPriceStamp = { at: new Date().toISOString(), source };
  localStorage.setItem(KEYS[scope][source], JSON.stringify(stamp));
}

export function loadPriceStamp(
  scope: PriceStampScope,
  source?: PriceSource,
): StoredPriceStamp | null {
  if (source) {
    const current = parseStamp(localStorage.getItem(KEYS[scope][source]), source);
    if (current) return current;
    const legacy = parseStamp(localStorage.getItem(LEGACY[scope]), "BrickLink");
    return legacy?.source === source ? legacy : null;
  }
  const stamps = loadPriceStamps(scope);
  if (stamps.length === 0) return null;
  return stamps.reduce((best, row) => (row.at > best.at ? row : best));
}

export function loadPriceStamps(scope: PriceStampScope): StoredPriceStamp[] {
  const out: StoredPriceStamp[] = [];
  for (const source of ["BrickLink", "BrickOwl"] as const) {
    const stamp = loadPriceStamp(scope, source);
    if (stamp) out.push(stamp);
  }
  return out;
}

export function loadPricesFetchedAt(scope: PriceStampScope): string | null {
  return loadPriceStamp(scope)?.at ?? null;
}

/** Ostatni znany update cen (wanted lub magazyn). */
export function lastPricesFetchedAt(): string | null {
  const stamps = [
    ...loadPriceStamps("wanted"),
    ...loadPriceStamps("inventory"),
  ]
    .map((row) => row.at)
    .filter(Boolean);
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
  const stamps = stampsFromRows(rows);
  if (stamps.length === 0) return null;
  return stamps.reduce((best, row) => (row.at > best.at ? row : best));
}

export function stampsFromRows(
  rows: Array<{ blPriceFetchedAt: string | null; boPriceFetchedAt: string | null }>,
): StoredPriceStamp[] {
  let bl: string | null = null;
  let bo: string | null = null;
  for (const row of rows) {
    if (row.blPriceFetchedAt && (!bl || row.blPriceFetchedAt > bl)) bl = row.blPriceFetchedAt;
    if (row.boPriceFetchedAt && (!bo || row.boPriceFetchedAt > bo)) bo = row.boPriceFetchedAt;
  }
  const out: StoredPriceStamp[] = [];
  if (bl) out.push({ at: bl, source: "BrickLink" });
  if (bo) out.push({ at: bo, source: "BrickOwl" });
  return out;
}

export function oldestPriceStamp(stamps: StoredPriceStamp[]): StoredPriceStamp | null {
  if (stamps.length === 0) return null;
  return stamps.reduce((best, row) => (row.at < best.at ? row : best));
}

export function mergePriceStamps(
  stored: StoredPriceStamp[],
  fromRows: StoredPriceStamp[],
): StoredPriceStamp[] {
  const bySource = new Map<PriceSource, StoredPriceStamp>();
  for (const row of [...fromRows, ...stored]) {
    const prev = bySource.get(row.source);
    if (!prev || row.at > prev.at) bySource.set(row.source, row);
  }
  return (["BrickLink", "BrickOwl"] as const)
    .map((source) => bySource.get(source))
    .filter((row): row is StoredPriceStamp => Boolean(row));
}
