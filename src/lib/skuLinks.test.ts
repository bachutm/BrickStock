import { describe, expect, it } from "vitest";
import {
  bricklinkItemId,
  bricklinkUrl,
  brickowlUrl,
  rebrickableUrl,
  skuCatalogUrls,
} from "./skuLinks";

describe("skuLinks", () => {
  it("strips rebrickable suffix for bricklink", () => {
    expect(bricklinkItemId("75301-1")).toBe("75301");
    expect(bricklinkItemId("sw0001")).toBe("sw0001");
  });

  it("builds catalog urls", () => {
    expect(bricklinkUrl("75301-1", "SET")).toContain("catalogitem.page?S=75301");
    expect(bricklinkUrl("sw0001", "FIGURE")).toContain("catalogitem.page?M=sw0001");
    expect(bricklinkUrl("3001", "PART")).toContain("catalogitem.page?P=3001");
    expect(rebrickableUrl("75301", "SET")).toContain("/sets/75301-1/");
    expect(rebrickableUrl("fig-001", "FIGURE")).toContain("/minifigs/fig-001/");
    expect(rebrickableUrl("3001", "PART")).toContain("/parts/3001/");
    expect(brickowlUrl("75301-1")).toContain("brickowl.com/search/catalog?query=75301-1");
  });

  it("opens all catalog sites", () => {
    const urls = skuCatalogUrls("75301-1", "SET", "all");
    expect(urls).toHaveLength(3);
    expect(urls[0]).toContain("bricklink.com");
    expect(urls[1]).toContain("rebrickable.com");
    expect(urls[2]).toContain("brickowl.com");
  });

  it("ask does not open until the user picks a site", () => {
    expect(skuCatalogUrls("75301-1", "SET", "ask")).toEqual([]);
  });
});
