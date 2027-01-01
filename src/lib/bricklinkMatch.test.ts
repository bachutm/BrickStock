import { describe, expect, it } from "vitest";
import type { InventoryItem } from "../types/inventory";
import {
  compareStore,
  filterStoreRows,
  pickStockCopies,
  placedOrdersToImport,
  skuKey,
  storeBrickFill,
  storeBuyGrosze,
  storeMargin,
} from "./bricklinkMatch";

function item(partial: Partial<InventoryItem> & Pick<InventoryItem, "id" | "productSku">): InventoryItem {
  return {
    productId: 1,
    productName: partial.productSku,
    productType: "SET",
    instanceNumber: `${partial.productSku}.${partial.id}`,
    purchasePriceGrosze: 100,
    purchaseDate: null,
    purchaseSource: null,
    conditionLabel: "New",
    marketValueGrosze: 200,
    locationId: 1,
    locationName: "A",
    status: "IN_STOCK",
    notes: null,
    allocatedExtraGrosze: 0,
    photoCount: 0,
    createdAt: "",
    updatedAt: "",
    ...partial,
  };
}

describe("bricklinkMatch", () => {
  it("treats set sku with and without -1 as the same", () => {
    expect(skuKey("75192-1")).toBe("75192");
    expect(skuKey("75192")).toBe("75192");
  });

  it("picks unused in-stock copies of the same sku and condition", () => {
    const stock = [
      item({ id: 1, productSku: "75192", conditionLabel: "New" }),
      item({ id: 2, productSku: "75192-1", conditionLabel: "Used" }),
      item({ id: 3, productSku: "75192", conditionLabel: "Sealed" }),
    ];
    const picked = pickStockCopies(
      stock,
      {
        sku: "75192-1",
        name: "Falcon",
        productType: "SET",
        quantity: 2,
        newOrUsed: "N",
        completeness: "S",
        unitPriceGrosze: 1000,
        imageUrl: "",
      },
      new Set(),
    );
    expect(picked.map((row) => row.id)).toEqual([1, 3]);
  });

  it("compares local qty with store lots", () => {
    const rows = compareStore(
      [item({ id: 1, productSku: "75192" }), item({ id: 2, productSku: "75192-1" })],
      [
        {
          inventoryId: 9,
          sku: "75192-1",
          name: "Falcon",
          productType: "SET",
          quantity: 1,
          newOrUsed: "N",
          completeness: "C",
          unitPriceGrosze: 500,
        },
      ],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.localQty).toBe(2);
    expect(rows[0]?.copies.map((copy) => copy.id)).toEqual([1, 2]);
    expect(rows[0]?.storeQty).toBe(1);
    expect(rows[0]?.storeId).toBe(9);
    expect(filterStoreRows(rows, "75192", "SET", "yes", "N").map((row) => row.sku)).toEqual(["75192"]);
    expect(filterStoreRows(rows, "", "", "no", "")).toEqual([]);
  });

  it("keeps set and box copies of the same sku apart", () => {
    const rows = compareStore(
      [
        item({ id: 1, productSku: "75478", productType: "SET", conditionLabel: "Used · Complete" }),
        item({ id: 2, productSku: "75478-1", productType: "BOX", conditionLabel: "Used · Complete" }),
      ],
      [],
    );
    expect(rows.map((row) => [row.sku, row.productType, row.copies.map((copy) => copy.id)])).toEqual([
      ["75478", "SET", [1]],
      ["75478-1", "BOX", [2]],
    ]);
  });

  it("averages purchase and counts margin from the sell price", () => {
    expect(storeBuyGrosze([])).toBeNull();
    expect(storeBuyGrosze([{ purchasePriceGrosze: 10000 }, { purchasePriceGrosze: 12000 }])).toBe(11000);
    expect(storeMargin(10000, 13000)).toEqual({ profitGrosze: 3000, marginBps: 2308 });
    expect(storeMargin(13000, 10000)).toEqual({ profitGrosze: -3000, marginBps: -3000 });
    expect(storeMargin(10000, 0)).toBeNull();
    expect(storeMargin(null, 13000)).toBeNull();
  });

  it("skips imported, cancelled and purged placed orders", () => {
    expect(
      placedOrdersToImport(
        [
          { orderId: "1", status: "COMPLETED" },
          { orderId: "2", status: "CANCELLED" },
          { orderId: "3", status: "PAID" },
          { orderId: "4", status: "PURGED" },
        ],
        ["out:1"],
      ),
    ).toEqual(["3"]);
  });
});

describe("storeBrickFill", () => {
  it("fills five bricks at 100 percent and a partial fifth below that", () => {
    expect([0, 1, 2, 3, 4].map((index) => storeBrickFill(100, index))).toEqual([1, 1, 1, 1, 1]);
    expect(storeBrickFill(90, 4)).toBeCloseTo(0.5);
    expect(storeBrickFill(0, 0)).toBe(0);
  });
});
