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
};

export async function getApiQuotaStatus(): Promise<QuotaStatus[]> {
  return invoke<QuotaStatus[]>("get_api_quota_status");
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
