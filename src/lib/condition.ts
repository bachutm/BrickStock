export const ITEM_CONDITIONS = [
  "New",
  "Used",
  "Sealed",
  "Complete",
  "Incomplete",
] as const;

export type ItemCondition = (typeof ITEM_CONDITIONS)[number];

export type ConditionStatusKey =
  | "status.new"
  | "status.used"
  | "status.sealed"
  | "status.complete"
  | "status.incomplete";

const STATUS_KEYS: Record<ItemCondition, ConditionStatusKey> = {
  New: "status.new",
  Used: "status.used",
  Sealed: "status.sealed",
  Complete: "status.complete",
  Incomplete: "status.incomplete",
};

export function isItemCondition(value: string): value is ItemCondition {
  return (ITEM_CONDITIONS as readonly string[]).includes(value);
}

export function canonicalCondition(
  label: string | null | undefined,
): ItemCondition | "" {
  if (!label?.trim()) return "";
  const lower = label.trim().toLowerCase();
  if (lower === "sealed" || lower.includes("zafoli")) return "Sealed";
  if (lower === "complete" || lower.includes("złoż") || lower.includes("zloz") || lower.includes("zbudow") || lower.includes("built")) {
    return "Complete";
  }
  if (lower === "incomplete" || lower.includes("niekomplet") || lower.includes("incomplete")) {
    return "Incomplete";
  }
  if (lower === "new" || lower === "nowy" || lower === "n") return "New";
  if (
    lower === "used" ||
    lower === "używany" ||
    lower === "uzywany" ||
    lower.includes("używ") ||
    lower.includes("uzyw") ||
    lower === "u"
  ) {
    return "Used";
  }
  return "";
}

export function conditionStatusKey(
  label: string | null | undefined,
): ConditionStatusKey | null {
  const canonical = canonicalCondition(label);
  if (!canonical) return null;
  return STATUS_KEYS[canonical];
}
