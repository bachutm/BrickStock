import { describe, expect, it } from "vitest";
import { PLATFORM_HOME, bricklinkOrderUrl, bricklinkStoreUrl, userProfileUrl } from "./profileLinks";

describe("profileLinks", () => {
  it("builds user urls when username exists", () => {
    expect(userProfileUrl("bricklink", "Alice")).toBe(
      "https://store.bricklink.com/Alice#/terms",
    );
    expect(userProfileUrl("rebrickable", "bob")).toBe("https://rebrickable.com/users/bob/");
  });

  it("returns null without username or for klockoradar", () => {
    expect(userProfileUrl("bricklink", "  ")).toBeNull();
    expect(userProfileUrl("rebrickable", null)).toBeNull();
    expect(userProfileUrl("klockoradar", "a@b.pl")).toBeNull();
  });

  it("encodes username", () => {
    expect(userProfileUrl("bricklink", "a b")).toBe("https://store.bricklink.com/a%20b#/terms");
  });

  it("has https platform homes", () => {
    for (const url of Object.values(PLATFORM_HOME)) {
      expect(url.startsWith("https://")).toBe(true);
    }
  });

  it("builds a BrickLink order page url", () => {
    expect(bricklinkOrderUrl("26842642")).toBe(
      "https://www.bricklink.com/orderDetail.asp?ID=26842642",
    );
    expect(bricklinkOrderUrl("  ")).toBeNull();
  });

  it("builds a BrickLink store url from the username", () => {
    expect(bricklinkStoreUrl("ALISADA")).toBe("https://store.bricklink.com/ALISADA#/terms");
    expect(bricklinkStoreUrl("  ")).toBeNull();
  });
});
