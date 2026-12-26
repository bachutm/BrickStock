export type ThemePreference =
  | "light"
  | "dark"
  | "auto"
  | "xmas"
  | "halloween"
  | "starwars";
export type ResolvedTheme = "light" | "dark" | "xmas" | "halloween" | "starwars";

const STORAGE_KEY = "lego-warehouse-theme";
const STARWARS_KEY = "lego-warehouse-starwars";

const PREFS: ThemePreference[] = [
  "light",
  "dark",
  "auto",
  "xmas",
  "halloween",
  "starwars",
];

export function isStarWarsUnlocked(): boolean {
  return localStorage.getItem(STARWARS_KEY) === "1";
}

export function unlockStarWars(): boolean {
  if (isStarWarsUnlocked()) return false;
  localStorage.setItem(STARWARS_KEY, "1");
  window.dispatchEvent(new Event("lego-warehouse-starwars"));
  return true;
}

export function lockStarWars(): ThemePreference {
  localStorage.removeItem(STARWARS_KEY);
  const current = loadThemePreference();
  const next = current === "starwars" ? "auto" : current;
  if (next !== current) saveThemePreference(next);
  applyTheme(resolveTheme(next));
  window.dispatchEvent(new Event("lego-warehouse-starwars"));
  return next;
}

export function resetThemeAfterWipe(): void {
  localStorage.removeItem(STARWARS_KEY);
  saveThemePreference("auto");
  applyTheme(resolveTheme("auto"));
  window.dispatchEvent(new Event("lego-warehouse-starwars"));
  window.dispatchEvent(new Event("lego-warehouse-theme-reset"));
}

export function loadThemePreference(): ThemePreference {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw && (PREFS as string[]).includes(raw)) return raw as ThemePreference;
  return "auto";
}

export function saveThemePreference(value: ThemePreference): void {
  localStorage.setItem(STORAGE_KEY, value);
}

/** Auto: jasny 7:00–18:59, ciemny w nocy. */
export function resolveTheme(preference: ThemePreference, now = new Date()): ResolvedTheme {
  if (
    preference === "light" ||
    preference === "dark" ||
    preference === "xmas" ||
    preference === "halloween" ||
    preference === "starwars"
  ) {
    return preference;
  }
  const hour = now.getHours();
  return hour >= 7 && hour < 19 ? "light" : "dark";
}

export function splashTheme(now = new Date()): ResolvedTheme {
  const resolved = resolveTheme(loadThemePreference(), now);
  if (resolved === "starwars" && !isStarWarsUnlocked()) return resolveTheme("auto", now);
  return resolved;
}

export function applyTheme(resolved: ResolvedTheme): void {
  const next =
    resolved === "starwars" && !isStarWarsUnlocked() ? resolveTheme("auto") : resolved;
  const root = document.documentElement;
  root.dataset.theme = next;
  root.style.colorScheme = next === "light" ? "light" : "dark";
  root.style.background =
    next === "light"
      ? "#f5f5f7"
      : next === "xmas"
        ? "#14080c"
        : next === "halloween"
          ? "#1a1008"
          : next === "starwars"
            ? "#071422"
            : "#0b1020";
}
