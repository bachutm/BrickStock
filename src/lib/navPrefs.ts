const KEY = "lego-warehouse-nav-autoclose";

export function loadNavAutoClose(): boolean {
  const raw = localStorage.getItem(KEY);
  if (raw === "0") return false;
  if (raw === "1") return true;
  return true;
}

export function saveNavAutoClose(value: boolean): void {
  localStorage.setItem(KEY, value ? "1" : "0");
}
