import { describe, expect, it } from "vitest";
import { betterProfitSource, soldMaxGrosze } from "./inventory";
import {
  discountPct,
  formatDiscountPct,
  hasWantedMarketPrice,
  isCheapestWanted,
  isWantedDeal,
  wantedDealInfo,
  type Product,
} from "./product";

function row(patch: Partial<Product>): Product {
  return {
    id: 1,
    sku: "75301",
    name: "X",
    productType: "SET",
    series: null,
    releaseYear: null,
    pieceCount: null,
    imagePath: null,
    description: null,
    notes: null,
    wanted: true,
    wantedPriceGrosze: 10_000,
    wantedQty: 1,
    blPriceGrosze: null,
    blPriceFetchedAt: null,
    boPriceGrosze: null,
    boPriceFetchedAt: null,
    createdAt: "",
    updatedAt: "",
    ...patch,
  };
}

describe("wanted deals", () => {
  it("treats BrickOwl at or below target as a deal", () => {
    expect(isWantedDeal(row({ boPriceGrosze: 9_000 }))).toBe(true);
    expect(isWantedDeal(row({ blPriceGrosze: 9_999 }))).toBe(true);
    expect(isWantedDeal(row({ blPriceGrosze: 10_000 }))).toBe(true);
    expect(isWantedDeal(row({ blPriceGrosze: 11_000, boPriceGrosze: 10_000 }))).toBe(
      true,
    );
    expect(isWantedDeal(row({ blPriceGrosze: 11_000 }))).toBe(false);
    expect(hasWantedMarketPrice(row({ boPriceGrosze: 1 }))).toBe(true);
  });

  it("computes discount versus target", () => {
    expect(discountPct(8_000, 10_000)).toBe(20);
    expect(discountPct(10_000, 10_000)).toBe(0);
    expect(discountPct(12_000, 10_000)).toBe(-20);
    expect(formatDiscountPct(18)).toBe("−18%");
    expect(formatDiscountPct(-5)).toBe("+5%");
  });

  it("picks the cheaper source that beats the target", () => {
    const info = wantedDealInfo(
      row({ blPriceGrosze: 11_000, boPriceGrosze: 9_000, wantedPriceGrosze: 10_000 }),
    );
    expect(info?.source).toBe("bo");
    expect(info?.deltaGrosze).toBe(1_000);
  });

  it("marks the cheaper source only when both prices exist", () => {
    expect(isCheapestWanted(row({ blPriceGrosze: 9_000 }), "bl")).toBe(false);
    expect(
      isCheapestWanted(row({ blPriceGrosze: 9_000, boPriceGrosze: 11_000 }), "bl"),
    ).toBe(true);
    expect(
      isCheapestWanted(row({ blPriceGrosze: 9_000, boPriceGrosze: 11_000 }), "bo"),
    ).toBe(false);
    expect(
      isCheapestWanted(row({ blPriceGrosze: 10_000, boPriceGrosze: 10_000 }), "bl"),
    ).toBe(true);
    expect(isCheapestWanted(row({ blPriceGrosze: 0, boPriceGrosze: 0 }), "bl")).toBe(false);
    expect(isWantedDeal(row({ blPriceGrosze: 0, boPriceGrosze: 0 }))).toBe(false);
    expect(hasWantedMarketPrice(row({ blPriceGrosze: 0 }))).toBe(false);
  });
});

describe("valuation profit source", () => {
  it("picks the higher market vs purchase only with both sources", () => {
    expect(betterProfitSource(10_000, 12_000, null)).toBe(null);
    expect(betterProfitSource(10_000, 12_000, 15_000)).toBe("bo");
    expect(betterProfitSource(10_000, 16_000, 15_000)).toBe("bl");
    expect(betterProfitSource(10_000, 12_000, 12_000)).toBe(null);
  });

  it("takes the higher 6-month sale from BrickLink or BrickOwl", () => {
    expect(soldMaxGrosze(18_000, 15_000)).toBe(18_000);
    expect(soldMaxGrosze(null, 15_000)).toBe(15_000);
    expect(soldMaxGrosze(null, null)).toBe(0);
  });
});
