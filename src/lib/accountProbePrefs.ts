const KEY = "lego-warehouse-account-probe-min";
const EVENT = "lego-warehouse-account-probe-interval";

export const ACCOUNT_PROBE_INTERVALS = [0, 15, 60, 360, 1440] as const;
export type AccountProbeInterval = (typeof ACCOUNT_PROBE_INTERVALS)[number];

export function isAccountProbeInterval(value: number): value is AccountProbeInterval {
  return (ACCOUNT_PROBE_INTERVALS as readonly number[]).includes(value);
}

export function loadAccountProbeInterval(): AccountProbeInterval {
  const raw = localStorage.getItem(KEY);
  if (raw == null) return 60;
  const value = Number(raw);
  return isAccountProbeInterval(value) ? value : 60;
}

export function saveAccountProbeInterval(value: AccountProbeInterval): void {
  localStorage.setItem(KEY, String(value));
  window.dispatchEvent(new Event(EVENT));
}

export function subscribeAccountProbeInterval(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
}
