export type MarginTone = "low" | "ok" | "good" | "great" | "best";

export function marginTone(marginBps: number): MarginTone {
  const pct = marginBps / 100;
  if (pct < 10) return "low";
  if (pct < 15) return "ok";
  if (pct < 25) return "good";
  if (pct < 35) return "great";
  return "best";
}

export function marginToneColor(tone: MarginTone): string {
  if (tone === "low") return "var(--danger)";
  if (tone === "ok") return "#ff9f0a";
  if (tone === "good") return "#0a84ff";
  if (tone === "great") return "#30d158";
  return "#64d2ff";
}
