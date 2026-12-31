import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  loadPriceStamp,
  markPricesFetched,
  mergePriceStamps,
  oldestPriceStamp,
  pricesAreStale,
  stampFromRows,
  stampsFromRows,
} from "./priceFetchStamp";

const memory = new Map<string, string>();

beforeEach(() => {
  memory.clear();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
      clear: () => memory.clear(),
    },
  });
});

afterEach(() => {
  memory.clear();
});

describe("priceFetchStamp", () => {
  it("stores source with the timestamp", () => {
    markPricesFetched("inventory", "BrickOwl");
    const stamp = loadPriceStamp("inventory", "BrickOwl");
    expect(stamp?.source).toBe("BrickOwl");
    expect(stamp?.at).toMatch(/T/);
    expect(loadPriceStamp("inventory", "BrickLink")).toBeNull();
  });

  it("keeps BrickLink and BrickOwl stamps apart", () => {
    markPricesFetched("wanted", "BrickLink");
    markPricesFetched("wanted", "BrickOwl");
    expect(loadPriceStamp("wanted", "BrickLink")?.source).toBe("BrickLink");
    expect(loadPriceStamp("wanted", "BrickOwl")?.source).toBe("BrickOwl");
  });

  it("reads a legacy ISO string as BrickLink", () => {
    localStorage.setItem("lego-warehouse-wanted-prices-at", "2026-12-01T10:00:00.000Z");
    expect(loadPriceStamp("wanted", "BrickLink")).toEqual({
      at: "2026-12-01T10:00:00.000Z",
      source: "BrickLink",
    });
  });

  it("picks the newest row fetch and its database", () => {
    const stamp = stampFromRows([
      { blPriceFetchedAt: "2026-01-01T10:00:00Z", boPriceFetchedAt: "2026-01-02T10:00:00Z" },
      { blPriceFetchedAt: "2026-01-03T08:00:00Z", boPriceFetchedAt: null },
    ]);
    expect(stamp).toEqual({ at: "2026-01-03T08:00:00Z", source: "BrickLink" });
    expect(
      stampsFromRows([
        { blPriceFetchedAt: "2026-01-01T10:00:00Z", boPriceFetchedAt: "2026-01-02T10:00:00Z" },
        { blPriceFetchedAt: "2026-01-03T08:00:00Z", boPriceFetchedAt: null },
      ]),
    ).toEqual([
      { at: "2026-01-03T08:00:00Z", source: "BrickLink" },
      { at: "2026-01-02T10:00:00Z", source: "BrickOwl" },
    ]);
    expect(
      mergePriceStamps(
        [{ at: "2026-01-04T08:00:00Z", source: "BrickLink" }],
        [{ at: "2026-01-02T10:00:00Z", source: "BrickOwl" }],
      ),
    ).toEqual([
      { at: "2026-01-04T08:00:00Z", source: "BrickLink" },
      { at: "2026-01-02T10:00:00Z", source: "BrickOwl" },
    ]);
  });

  it("picks the oldest stamp when sources differ", () => {
    expect(
      oldestPriceStamp([
        { at: "2026-01-04T08:00:00Z", source: "BrickLink" },
        { at: "2026-01-02T10:00:00Z", source: "BrickOwl" },
      ]),
    ).toEqual({ at: "2026-01-02T10:00:00Z", source: "BrickOwl" });
  });

  it("pricesAreStale respects interval and last stamp", () => {
    expect(pricesAreStale(0)).toBe(false);
    expect(pricesAreStale(60)).toBe(true);
    markPricesFetched("wanted", "BrickLink");
    const now = Date.now();
    expect(pricesAreStale(60, now)).toBe(false);
    expect(pricesAreStale(60, now + 61 * 60_000)).toBe(true);
  });
});
