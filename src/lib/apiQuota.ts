import { invoke } from "@tauri-apps/api/core";

export type QuotaStatus = {
  provider: string;
  count: number;
  limit: number;
  remaining: number;
  warn: boolean;
  blocked: boolean;
  resetsAtUnix: number;
  resetsInSecs: number;
  capPct: number;
  cap: number;
  overCap: boolean;
};

export type QuotaQueueStatus = {
  kinds: string[];
  ready: boolean;
};

export async function getApiQuotaStatus(): Promise<QuotaStatus[]> {
  return invoke<QuotaStatus[]>("get_api_quota_status");
}

export async function getApiQuotaCap(): Promise<number> {
  return invoke<number>("get_api_quota_cap");
}

export async function setApiQuotaCap(pct: number): Promise<number> {
  return invoke<number>("set_api_quota_cap", { pct });
}

export async function getApiQuotaQueue(): Promise<QuotaQueueStatus> {
  return invoke<QuotaQueueStatus>("get_api_quota_queue");
}

export async function setApiQuotaQueue(kinds: string[]): Promise<QuotaQueueStatus> {
  return invoke<QuotaQueueStatus>("set_api_quota_queue", { kinds });
}

export async function clearApiQuotaQueue(): Promise<QuotaQueueStatus> {
  return invoke<QuotaQueueStatus>("clear_api_quota_queue");
}

export function bulkWouldExceedCap(
  rows: QuotaStatus[],
  need: Partial<Record<"bricklink" | "brickowl" | "rebrickable", number>>,
): QuotaStatus | null {
  const hits = rows.filter((row) => {
    const add = need[row.provider as "bricklink" | "brickowl" | "rebrickable"] ?? 0;
    if (add <= 0) return false;
    return row.count >= row.cap || row.count + add > row.cap;
  });
  return hits.sort((a, b) => a.cap - a.count - (b.cap - b.count))[0] ?? null;
}

export function formatResetsIn(secs: number, tMin: (n: number) => string, tHr: (n: number) => string): string {
  if (secs <= 0) return tMin(0);
  const mins = Math.ceil(secs / 60);
  if (mins < 60) return tMin(mins);
  const hours = Math.ceil(mins / 60);
  return tHr(hours);
}

export function worstQuota(rows: QuotaStatus[]): QuotaStatus | null {
  const blocked = rows.find((row) => row.blocked);
  if (blocked) return blocked;
  const warn = rows
    .filter((row) => row.warn)
    .sort((a, b) => a.remaining - b.remaining)[0];
  return warn ?? null;
}

/** Czy któryś z podanych providerów (np. podłączonych) ma wyczerpany dzienny limit. */
export function isQuotaBlocked(
  rows: QuotaStatus[],
  providers: Array<"bricklink" | "brickowl" | "rebrickable">,
): boolean {
  const want = new Set(providers);
  return rows.some((row) => want.has(row.provider as "bricklink" | "brickowl" | "rebrickable") && row.blocked);
}
