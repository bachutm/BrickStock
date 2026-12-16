const KEY = "lego-warehouse-display-name";
const EVENT = "lego-warehouse-display-name";
export const DEFAULT_DISPLAY_NAME = "bachutm";

export type GreetingKey =
  | "dash.greet.morning"
  | "dash.greet.afternoon"
  | "dash.greet.evening"
  | "dash.greet.night";

export function hasDisplayName(): boolean {
  return Boolean(localStorage.getItem(KEY)?.trim());
}

export function loadDisplayName(): string {
  return localStorage.getItem(KEY)?.trim() || DEFAULT_DISPLAY_NAME;
}

export function saveDisplayName(value: string): void {
  const next = value.trim();
  if (next) localStorage.setItem(KEY, next);
  else localStorage.removeItem(KEY);
  window.dispatchEvent(new Event(EVENT));
}

export function subscribeDisplayName(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
}

export function greetingKey(date = new Date()): GreetingKey {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return "dash.greet.morning";
  if (hour >= 12 && hour < 18) return "dash.greet.afternoon";
  if (hour >= 18 && hour < 22) return "dash.greet.evening";
  return "dash.greet.night";
}
