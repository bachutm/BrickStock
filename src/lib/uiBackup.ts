const SKIP = /draft|last-profile|seen-version|prices-at|photos-at|minifigs-at|skip-auto/;

export function collectUiSettings(): string {
  const out: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (!key || !key.startsWith("lego-warehouse-") || SKIP.test(key)) continue;
    const value = localStorage.getItem(key);
    if (value != null) out[key] = value;
  }
  return JSON.stringify(out);
}

export function applyUiSettings(raw: string | null | undefined): void {
  if (!raw) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return;
  }
  if (!parsed || typeof parsed !== "object") return;
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!key.startsWith("lego-warehouse-") || typeof value !== "string") continue;
    if (SKIP.test(key)) continue;
    localStorage.setItem(key, value);
  }
}
