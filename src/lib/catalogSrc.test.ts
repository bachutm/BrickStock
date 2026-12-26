import { describe, expect, it } from "vitest";
import { catalogSrc } from "./catalogSrc";

describe("catalogSrc", () => {
  it("returns null without a sku", () => {
    expect(catalogSrc(null)).toBeNull();
    expect(catalogSrc("  ")).toBeNull();
  });
});
