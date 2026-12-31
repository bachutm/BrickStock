export const ITEM_CONDITIONS = [
  "New",
  "Used",
  "Sealed",
  "Complete",
  "Incomplete",
] as const;

export const CONDITION_GRADES = ["New", "Used"] as const;
export const CONDITION_COMPLETENESS = ["Sealed", "Complete", "Incomplete"] as const;

export type ItemCondition = (typeof ITEM_CONDITIONS)[number];
export type ConditionGrade = (typeof CONDITION_GRADES)[number];
export type ConditionCompleteness = (typeof CONDITION_COMPLETENESS)[number];

export type ConditionPair = {
  grade: ConditionGrade | "";
  completeness: ConditionCompleteness | "";
};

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
  const pair = parseCondition(label);
  if (pair.completeness) return pair.completeness;
  if (pair.grade) return pair.grade;
  return "";
}

export function parseCondition(label: string | null | undefined): ConditionPair {
  const raw = label?.trim() ?? "";
  if (!raw) return { grade: "", completeness: "" };
  const parts = raw.split(/\s*[·|,/]\s*/).map((part) => part.trim()).filter(Boolean);
  let grade: ConditionGrade | "" = "";
  let completeness: ConditionCompleteness | "" = "";
  for (const part of parts.length > 0 ? parts : [raw]) {
    const token = canonicalToken(part);
    if (token === "New" || token === "Used") grade = token;
    if (token === "Sealed" || token === "Complete" || token === "Incomplete") {
      completeness = token;
    }
  }
  if (!grade && completeness === "Sealed") grade = "New";
  if (!grade && (completeness === "Complete" || completeness === "Incomplete")) grade = "Used";
  return { grade, completeness };
}

export function formatCondition(
  grade: ConditionGrade | "",
  completeness: ConditionCompleteness | "",
): string {
  if (grade && completeness) return `${grade} · ${completeness}`;
  return grade || completeness || "";
}

export function conditionTokens(label: string | null | undefined): ItemCondition[] {
  const pair = parseCondition(label);
  const out: ItemCondition[] = [];
  if (pair.grade) out.push(pair.grade);
  if (pair.completeness) out.push(pair.completeness);
  return out;
}

export function toggleCondition(current: string, token: ItemCondition): string {
  const pair = parseCondition(current);
  if (token === "New" || token === "Used") {
    return formatCondition(pair.grade === token ? "" : token, pair.completeness);
  }
  return formatCondition(pair.grade, pair.completeness === token ? "" : token);
}

export function conditionStatusKey(
  label: string | null | undefined,
): ConditionStatusKey | null {
  const canonical = canonicalCondition(label);
  if (!canonical) return null;
  return STATUS_KEYS[canonical];
}

export function conditionDisplay(
  label: string | null | undefined,
  t: (key: ConditionStatusKey) => string,
): string {
  if (!label?.trim()) return "—";
  const pair = parseCondition(label);
  const bits = [
    pair.grade ? t(STATUS_KEYS[pair.grade]) : "",
    pair.completeness ? t(STATUS_KEYS[pair.completeness]) : "",
  ].filter(Boolean);
  if (bits.length > 0) return bits.join(", ");
  return label;
}

function canonicalToken(label: string): ItemCondition | "" {
  const lower = label.trim().toLowerCase();
  if (lower === "sealed" || lower.includes("zafoli")) return "Sealed";
  if (
    lower === "complete" ||
    lower.includes("złoż") ||
    lower.includes("zloz") ||
    lower.includes("zbudow") ||
    lower.includes("built")
  ) {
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
