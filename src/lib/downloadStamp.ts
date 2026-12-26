const KEYS = {
  photos: "lego-warehouse-photos-at",
  minifigs: "lego-warehouse-minifigs-at",
} as const;

export type DownloadStampKind = keyof typeof KEYS;

export function markDownloadAt(kind: DownloadStampKind): void {
  localStorage.setItem(KEYS[kind], new Date().toISOString());
}

export function loadDownloadAt(kind: DownloadStampKind): string | null {
  const raw = localStorage.getItem(KEYS[kind]);
  return raw && raw.includes("T") ? raw : null;
}
