import { APP_RELEASE_DATE, APP_VERSION, GITHUB_URL } from "./appMeta";

export const GITHUB_REPO = "bachutm/BrickStock";
const API = `https://api.github.com/repos/${GITHUB_REPO}`;
const HEADERS = {
  Accept: "application/vnd.github+json",
  "User-Agent": "BrickStock",
};

export type GithubUpdateStatus = "current" | "available" | "unknown";

export type GithubUpdate = {
  status: GithubUpdateStatus;
  latest?: string;
  url: string;
};

export function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, "").split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, "").split(".").map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da - db;
  }
  return 0;
}

export async function latestGithubDownloadUrl(): Promise<string> {
  try {
    const release = await fetch(`${API}/releases/latest`, { headers: HEADERS });
    if (!release.ok) return GITHUB_URL;
    const data = (await release.json()) as {
      html_url?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    };
    const asset = (data.assets ?? []).find((row) =>
      String(row.name ?? "")
        .toLowerCase()
        .endsWith(".appimage"),
    );
    return asset?.browser_download_url || data.html_url || GITHUB_URL;
  } catch {
    return GITHUB_URL;
  }
}

export async function checkGithubUpdate(): Promise<GithubUpdate> {
  try {
    const release = await fetch(`${API}/releases/latest`, { headers: HEADERS });
    if (release.ok) {
      const data = (await release.json()) as {
        tag_name?: string;
        html_url?: string;
      };
      const tag = String(data.tag_name ?? "").replace(/^v/i, "");
      if (tag) {
        return {
          status: compareSemver(tag, APP_VERSION) > 0 ? "available" : "current",
          latest: tag,
          url: data.html_url || GITHUB_URL,
        };
      }
    }
    const commits = await fetch(`${API}/commits?sha=main&per_page=1`, {
      headers: HEADERS,
    });
    if (!commits.ok) {
      return { status: "unknown", url: GITHUB_URL };
    }
    const rows = (await commits.json()) as Array<{
      sha?: string;
      html_url?: string;
      commit?: { committer?: { date?: string }; author?: { date?: string } };
    }>;
    const row = rows[0];
    const date = row?.commit?.committer?.date ?? row?.commit?.author?.date;
    const releaseEnd = Date.parse(`${APP_RELEASE_DATE}T23:59:59Z`);
    const newer = date != null && Date.parse(date) > releaseEnd;
    return {
      status: newer ? "available" : "current",
      latest: row?.sha?.slice(0, 7),
      url: row?.html_url || GITHUB_URL,
    };
  } catch {
    return { status: "unknown", url: GITHUB_URL };
  }
}
