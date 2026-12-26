const KEY = "lego-warehouse-auto-dashboard";
const LAST_KEY = "lego-warehouse-last-profile";
const SKIP_KEY = "lego-warehouse-skip-auto-dashboard";

export function loadAutoDashboard(): boolean {
  return localStorage.getItem(KEY) === "1";
}

export function saveAutoDashboard(value: boolean): void {
  localStorage.setItem(KEY, value ? "1" : "0");
}

export function saveLastProfileId(id: string): void {
  localStorage.setItem(LAST_KEY, id);
}

export function loadLastProfileId(): string | null {
  return localStorage.getItem(LAST_KEY);
}

export function markSkipAutoDashboard(): void {
  sessionStorage.setItem(SKIP_KEY, "1");
}

export function takeSkipAutoDashboard(): boolean {
  const skip = sessionStorage.getItem(SKIP_KEY) === "1";
  sessionStorage.removeItem(SKIP_KEY);
  return skip;
}
