const KEY = "lego-warehouse-unwant-on-stock";
const BL_USED_KEY = "lego-warehouse-wanted-bl-used";
const BO_USED_KEY = "lego-warehouse-wanted-bo-used";

export function loadUnwantOnStock(): boolean {
  return localStorage.getItem(KEY) === "1";
}

export function saveUnwantOnStock(value: boolean): void {
  localStorage.setItem(KEY, value ? "1" : "0");
}

export function loadWantedBlUsed(): boolean {
  return localStorage.getItem(BL_USED_KEY) === "1";
}

export function saveWantedBlUsed(value: boolean): void {
  localStorage.setItem(BL_USED_KEY, value ? "1" : "0");
}

export function loadWantedBoUsed(): boolean {
  return localStorage.getItem(BO_USED_KEY) === "1";
}

export function saveWantedBoUsed(value: boolean): void {
  localStorage.setItem(BO_USED_KEY, value ? "1" : "0");
}
