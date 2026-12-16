const KEY = "lego-warehouse-ui-scale";
const EVENT = "lego-warehouse-ui-scale";
const DESIGN_W = 1280;
const DESIGN_H = 800;

export const UI_SCALES = ["auto", 90, 100, 110, 125] as const;
export type UiScale = (typeof UI_SCALES)[number];

export function loadUiScale(): UiScale {
  const raw = localStorage.getItem(KEY);
  if (raw === "auto") return "auto";
  const n = Number(raw);
  if (n === 90 || n === 100 || n === 110 || n === 125) return n;
  return 100;
}

export function saveUiScale(value: UiScale): void {
  localStorage.setItem(KEY, String(value));
  window.dispatchEvent(new CustomEvent(EVENT, { detail: value }));
}

export function resetUiScale(): void {
  localStorage.removeItem(KEY);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: 100 satisfies UiScale }));
  applyUiScale(100);
}

export function resolveUiZoom(
  value: UiScale,
  width?: number,
  height?: number,
): number {
  if (value !== "auto") return value / 100;
  const w = width ?? window.innerWidth;
  const h = height ?? window.innerHeight;
  const zoom = Math.min(w / DESIGN_W, h / DESIGN_H);
  return Math.min(1.5, Math.max(0.75, zoom));
}

export function applyUiScale(value: UiScale): void {
  const raw = resolveUiZoom(value);
  const zoom = value === "auto" ? Math.round(raw * 20) / 20 : raw;
  document.documentElement.style.setProperty("--ui-zoom", String(zoom));
}

export function subscribeUiScale(onChange: (value: UiScale) => void): () => void {
  const handler = (event: Event) => {
    onChange((event as CustomEvent<UiScale>).detail);
  };
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
