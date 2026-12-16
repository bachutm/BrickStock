import { APP_VERSION } from "./appMeta";
import { compareSemver } from "./githubUpdate";
import type { Locale } from "../i18n/locale";

const SEEN_KEY = "lego-warehouse-seen-version";

export type ChangelogEntry = {
  version: string;
  date: string;
  body: string;
};

export function parseChangelog(raw: string): ChangelogEntry[] {
  const chunks = raw.split(/^v(?=\d)/m).filter((chunk) => chunk.trim());
  return chunks.map((chunk) => {
    const [first, ...rest] = chunk.split("\n");
    const match = /^([\d.]+)\s+[—-]\s+(\d{4}-\d{2}-\d{2})\s*$/.exec(first.trim());
    return {
      version: match?.[1] ?? first.trim(),
      date: match?.[2] ?? "",
      body: rest.join("\n").trim(),
    };
  });
}

export async function loadChangelog(locale: Locale = "pl"): Promise<ChangelogEntry[]> {
  const res = await fetch(`/app-changelog.${locale}.txt`);
  if (!res.ok && locale !== "en") {
    const fallback = await fetch("/app-changelog.en.txt");
    if (!fallback.ok) return [];
    return parseChangelog(await fallback.text());
  }
  if (!res.ok) return [];
  return parseChangelog(await res.text());
}

export function readSeenVersion(): string | null {
  return localStorage.getItem(SEEN_KEY);
}

export function markChangelogSeen(version = APP_VERSION): void {
  localStorage.setItem(SEEN_KEY, version);
}

export function hasUnseenChangelog(): boolean {
  const seen = readSeenVersion();
  if (!seen) {
    markChangelogSeen(APP_VERSION);
    return false;
  }
  return compareSemver(APP_VERSION, seen) > 0;
}

export function entriesSince(entries: ChangelogEntry[], seen: string | null): ChangelogEntry[] {
  if (!seen) return entries.slice(0, 1);
  return entries.filter((entry) => compareSemver(entry.version, seen) > 0);
}
