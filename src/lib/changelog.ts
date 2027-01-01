import changelogDe from "./app-changelog.de.txt?raw";
import changelogEn from "./app-changelog.en.txt?raw";
import changelogPl from "./app-changelog.pl.txt?raw";
import { APP_VERSION } from "./appMeta";
import { compareSemver, GITHUB_REPO } from "./githubUpdate";
import type { Locale } from "../i18n/locale";

const RELEASE_SECTION: Record<Locale, string> = {
  pl: "Polski",
  en: "English",
  de: "Deutsch",
};

const BUNDLED_CHANGELOG: Record<Locale, string> = {
  pl: changelogPl,
  en: changelogEn,
  de: changelogDe,
};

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

function notesIfVersioned(text: string): string | null {
  const trimmed = text.trim();
  if (!/^v\d/m.test(trimmed)) return null;
  return trimmed;
}

export function extractReleaseNotes(body: string, locale: Locale): string | null {
  const title = RELEASE_SECTION[locale];
  const details = body.match(
    new RegExp(`<details>\\s*<summary>\\s*${title}\\s*</summary>([\\s\\S]*?)</details>`, "i"),
  );
  const fromDetails = notesIfVersioned(details?.[1] ?? "");
  if (fromDetails) return fromDetails;

  const others = Object.values(RELEASE_SECTION)
    .filter((name) => name !== title)
    .join("|");
  const heading = body.match(
    new RegExp(
      `(?:^|\\n)\\s*${title}\\s*\\n([\\s\\S]*?)(?=\\n\\s*(?:${others})\\s*(?:\\n|$)|$)`,
      "i",
    ),
  );
  return notesIfVersioned(heading?.[1] ?? "");
}

async function loadBundledChangelog(locale: Locale): Promise<ChangelogEntry[]> {
  const raw = (BUNDLED_CHANGELOG[locale] ?? BUNDLED_CHANGELOG.en).trim();
  if (raw) return parseChangelog(raw);
  const res = await fetch(`/app-changelog.${locale}.txt`);
  if (!res.ok && locale !== "en") {
    const fallback = await fetch("/app-changelog.en.txt");
    if (!fallback.ok) return [];
    return parseChangelog(await fallback.text());
  }
  if (!res.ok) return [];
  return parseChangelog(await res.text());
}

async function loadRemoteChangelog(locale: Locale): Promise<ChangelogEntry[] | null> {
  try {
    const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "BrickStock",
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { body?: string };
    const text = extractReleaseNotes(data.body ?? "", locale);
    if (!text) return null;
    const entries = parseChangelog(text);
    return entries.length > 0 ? entries : null;
  } catch {
    return null;
  }
}

export function pickChangelog(
  bundled: ChangelogEntry[],
  remote: ChangelogEntry[] | null,
): ChangelogEntry[] {
  if (!remote || remote.length === 0) return bundled;
  const bundledVer = bundled[0]?.version;
  const remoteVer = remote[0]?.version;
  if (bundledVer && remoteVer && compareSemver(bundledVer, remoteVer) >= 0) {
    return bundled;
  }
  return remote;
}

export async function loadChangelog(locale: Locale = "pl"): Promise<ChangelogEntry[]> {
  const bundled = await loadBundledChangelog(locale);
  const remote = await loadRemoteChangelog(locale);
  return pickChangelog(bundled, remote);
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
