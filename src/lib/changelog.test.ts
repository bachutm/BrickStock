import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { entriesSince, extractReleaseNotes, parseChangelog, pickChangelog } from "./changelog";

const SAMPLE = `v0.1.1 — 2026-12-13

- Fix A

v0.1.0 — 2026-12-12

- First
`;

describe("changelog", () => {
  it("parses version blocks", () => {
    const entries = parseChangelog(SAMPLE);
    expect(entries).toHaveLength(2);
    expect(entries[0]?.version).toBe("0.1.1");
    expect(entries[0]?.body).toContain("Fix A");
  });

  it("reads one language from the release body", () => {
    const body = `<details>
<summary>Polski</summary>

v0.1.4 — 2026-12-17

- Windows

</details>

<details>
<summary>English</summary>

v0.1.4 — 2026-12-17

- Windows app

</details>`;
    expect(extractReleaseNotes(body, "en")).toContain("Windows app");
    expect(extractReleaseNotes(body, "pl")).not.toContain("Windows app");
    expect(extractReleaseNotes("brak sekcji", "pl")).toBeNull();
  });

  it("reads GitHub headings without details tags", () => {
    const body = ` 
 Polski 

v0.1.5 — 2026-12-26

Co doszło od 0.1.4:

- Profile

 English 

v0.1.5 — 2026-12-26

New since 0.1.4:

- Profiles

 Deutsch 

v0.1.5 — 2026-12-26

Neu seit 0.1.4:

- Profile
`;
    expect(extractReleaseNotes(body, "pl")).toContain("Co doszło");
    expect(extractReleaseNotes(body, "pl")).not.toContain("New since");
    expect(extractReleaseNotes(body, "en")).toContain("New since");
    expect(extractReleaseNotes(body, "en")).not.toContain("Neu seit");
    expect(extractReleaseNotes(body, "de")).toContain("Neu seit");
  });

  it("filters newer than last seen", () => {
    const entries = parseChangelog(SAMPLE);
    expect(entriesSince(entries, "0.1.0").map((row) => row.version)).toEqual(["0.1.1"]);
  });

  it("keeps bundled notes when they are newer than GitHub", () => {
    const bundled = parseChangelog(`v0.1.5 — 2026-12-26\n\n- Local\n\n${SAMPLE}`);
    const remote = parseChangelog(SAMPLE);
    expect(pickChangelog(bundled, remote)[0]?.version).toBe("0.1.5");
    expect(pickChangelog(remote, remote)[0]?.version).toBe("0.1.1");
    expect(pickChangelog(bundled, null)[0]?.version).toBe("0.1.5");
    const sameRemote = parseChangelog(`v0.1.5 — 2026-12-26\n\n- GitHub\n\n${SAMPLE}`);
    expect(pickChangelog(bundled, sameRemote)[0]?.body).toContain("Local");
  });

  it("keeps src changelog copies equal to public", () => {
    for (const locale of ["pl", "en", "de"] as const) {
      const src = readFileSync(new URL(`./app-changelog.${locale}.txt`, import.meta.url), "utf8");
      const pub = readFileSync(new URL(`../../public/app-changelog.${locale}.txt`, import.meta.url), "utf8");
      expect(src).toBe(pub);
    }
  });
});
