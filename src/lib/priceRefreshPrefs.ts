const KEY = "lego-warehouse-price-refresh-min";
const EVENT = "lego-warehouse-price-refresh";

export const PRICE_REFRESH_INTERVALS = [0, 15, 60, 360, 1440] as const;
export type PriceRefreshInterval = (typeof PRICE_REFRESH_INTERVALS)[number];

export function isPriceRefreshInterval(value: number): value is PriceRefreshInterval {
  return (PRICE_REFRESH_INTERVALS as readonly number[]).includes(value);
}

export function loadPriceRefreshInterval(): PriceRefreshInterval {
  const raw = Number(localStorage.getItem(KEY));
  return isPriceRefreshInterval(raw) ? raw : 360;
}

export function savePriceRefreshInterval(value: PriceRefreshInterval): void {
  localStorage.setItem(KEY, String(value));
  window.dispatchEvent(new Event(EVENT));
}

export function subscribePriceRefresh(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
}
