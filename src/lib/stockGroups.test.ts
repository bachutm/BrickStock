import { describe, expect, it } from "vitest";
import type { InventoryItem } from "../types/inventory";
import { groupStockBySku, splitGroupedGrosze, stockGroupSame } from "./stockGroups";

function item(id: number, sku: string, extra: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id,
    productId: id,
    productSku: sku,
    productName: sku,
    productType: "SET",
    instanceNumber: `${sku}.${id}`,
    purchasePriceGrosze: 100,
    purchaseDate: null,
    purchaseSource: null,
    conditionLabel: "New",
    marketValueGrosze: 0,
    locationId: 1,
    locationName: "Dom",
    status: "IN_STOCK",
    notes: null,
    allocatedExtraGrosze: 0,
    photoCount: 0,
    createdAt: "",
    updatedAt: "",
    ...extra,
  };
}

describe("groupStockBySku", () => {
  it("keeps first-seen order and counts copies", () => {
    const groups = groupStockBySku([
      item(1, "75192"),
      item(2, "10294"),
      item(3, "75192"),
      item(4, " 75192 "),
    ]);
    expect(groups.map((group) => [group.item.productSku, group.count])).toEqual([
      ["75192", 3],
      ["10294", 1],
    ]);
    expect(groups[0]?.members.map((row) => row.id)).toEqual([1, 3, 4]);
  });

  it("treats mixed warehouse as different", () => {
    const members = [item(1, "75192"), item(2, "75192", { locationName: "Piwnica" })];
    expect(stockGroupSame(members, (row) => row.locationName)).toBe(false);
    expect(stockGroupSame(members, (row) => row.conditionLabel)).toBe(true);
  });

  it("splits a grouped valuation total across copies", () => {
    expect(splitGroupedGrosze(105656, 2)).toEqual([52828, 52828]);
    expect(splitGroupedGrosze(100, 3)).toEqual([34, 33, 33]);
    expect(splitGroupedGrosze(52828, 1)).toEqual([52828]);
  });
});
