export type ApiProgress = {
  current: number;
  total: number;
  sku: string;
  kind?: "prices" | "photos" | string;
};

/** shortcut: linear ETA from first tick, upgrade if API sends remaining-ms */
export function etaSeconds(
  startedAtMs: number,
  current: number,
  total: number,
  now = Date.now(),
): number | null {
  if (current <= 0 || total <= current) return null;
  const elapsed = now - startedAtMs;
  if (elapsed < 400) return null;
  return Math.max(1, Math.round(((elapsed / current) * (total - current)) / 1000));
}

export function busyEtaLabel(
  startedAtMs: number | null,
  current: number | undefined,
  total: number | undefined,
  now = Date.now(),
): { kind: "eta"; seconds: number } | { kind: "wait" } | null {
  if (startedAtMs == null) return null;
  if (current != null && total != null) {
    const eta = etaSeconds(startedAtMs, current, total, now);
    if (eta != null) return { kind: "eta", seconds: eta };
  }
  return { kind: "wait" };
}

export function formatBusyEta(
  startedAtMs: number | null,
  current: number | undefined,
  total: number | undefined,
  now: number,
  etaText: (seconds: number) => string,
  waitText: string,
): string | undefined {
  const label = busyEtaLabel(startedAtMs, current, total, now);
  if (!label) return undefined;
  return label.kind === "eta" ? etaText(label.seconds) : waitText;
}

export function overlayFromProgress(payload: ApiProgress | null): ApiProgress | null {
  if (!payload) return null;
  if (payload.total <= 0 && payload.current <= 0) return null;
  return payload;
}

export function subscribeApiProgress(
  onChange: (value: ApiProgress | null) => void,
): () => void {
  let unlisten: (() => void) | undefined;
  let cancelled = false;
  void import("@tauri-apps/api/event")
    .then(({ listen }) => {
      if (cancelled) return undefined;
      return listen<ApiProgress>("api-progress", (event) => {
        onChange(overlayFromProgress(event.payload));
      });
    })
    .then((fn) => {
      if (!fn) return;
      if (cancelled) {
        fn();
        return;
      }
      unlisten = fn;
    })
    .catch(() => undefined);
  return () => {
    cancelled = true;
    unlisten?.();
  };
}
