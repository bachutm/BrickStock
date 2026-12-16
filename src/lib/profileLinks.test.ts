import { describe, expect, it } from "vitest";
import { PLATFORM_HOME, userProfileUrl } from "./profileLinks";

describe("profileLinks", () => {
  it("builds user urls when username exists", () => {
    expect(userProfileUrl("bricklink", "Alice")).toBe(
      "https://www.bricklink.com/v2/browse.page?u=Alice",
    );
    expect(userProfileUrl("rebrickable", "bob")).toBe("https://rebrickable.com/users/bob/");
  });

  it("returns null without username or for klockoradar", () => {
    expect(userProfileUrl("bricklink", "  ")).toBeNull();
    expect(userProfileUrl("rebrickable", null)).toBeNull();
    expect(userProfileUrl("klockoradar", "a@b.pl")).toBeNull();
  });

  it("encodes username", () => {
    expect(userProfileUrl("bricklink", "a b")).toContain("u=a%20b");
  });

  it("has https platform homes", () => {
    for (const url of Object.values(PLATFORM_HOME)) {
      expect(url.startsWith("https://")).toBe(true);
    }
  });
});
