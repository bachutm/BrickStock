import { describe, expect, it } from "vitest";
import { entriesSince, extractReleaseNotes, parseChangelog } from "./changelog";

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

  it("filters newer than last seen", () => {
    const entries = parseChangelog(SAMPLE);
    expect(entriesSince(entries, "0.1.0").map((row) => row.version)).toEqual(["0.1.1"]);
  });
});
