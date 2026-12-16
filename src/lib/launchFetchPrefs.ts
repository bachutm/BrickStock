const KEY = "lego-warehouse-launch-fetch";
const EVENT = "lego-warehouse-launch-fetch";

export type LaunchFetchPrefs = {
  prices: boolean;
  photos: boolean;
};

const FALLBACK: LaunchFetchPrefs = { prices: false, photos: false };

export function loadLaunchFetch(): LaunchFetchPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "");
    return {
      prices: Boolean(raw?.prices),
      photos: Boolean(raw?.photos),
    };
  } catch {
    return { ...FALLBACK };
  }
}

export function saveLaunchFetch(next: LaunchFetchPrefs): void {
  localStorage.setItem(KEY, JSON.stringify({ prices: next.prices, photos: next.photos }));
  window.dispatchEvent(new Event(EVENT));
}

export function subscribeLaunchFetch(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
}
