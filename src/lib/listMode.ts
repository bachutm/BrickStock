import type { MessageKey } from "../i18n";

export type ListMode = "stock" | "wanted" | "both";

export function listModeKey(mode: ListMode): MessageKey {
  switch (mode) {
    case "wanted":
      return "listMode.wanted";
    case "both":
      return "listMode.both";
    default:
      return "listMode.stock";
  }
}

/** @deprecated Prefer listModeKey + t() when i18n is available. */
export function listModeLabel(mode: ListMode): string {
  switch (mode) {
    case "wanted":
      return "Lista życzeń";
    case "both":
      return "Magazyn i Lista Życzeń";
    default:
      return "Magazyn";
  }
}

export function needsWarehouse(mode: ListMode): boolean {
  return mode === "stock" || mode === "both";
}
