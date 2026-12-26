import { describe, expect, it } from "vitest";
import { csvTypeKey, groupCsvItems, visibleCsvNotes } from "./csvImportDoc";
import type { PurchaseItemRow } from "../types/purchase";

function item(partial: Partial<PurchaseItemRow> & Pick<PurchaseItemRow, "productSku" | "productType">): PurchaseItemRow {
  return {
    id: 1,
    purchaseId: 1,
    productId: 1,
    productName: partial.productSku,
    inventoryItemId: 1,
    instanceNumber: `${partial.productSku}.1`,
    unitCostGrosze: 100,
    allocatedExtraGrosze: 0,
    ...partial,
  };
}

describe("csv import document", () => {
  it("groups sets before figures and keeps custom types", () => {
    const groups = groupCsvItems([
      item({ productSku: "sw0001", productType: "FIGURE" }),
      item({ productSku: "75301", productType: "SET" }),
      item({ productSku: "sticker", productType: "CUSTOM:Naklejka" }),
    ]);
    expect(groups.map((group) => group.type)).toEqual(["SET", "FIGURE", "CUSTOM:Naklejka"]);
    expect(csvTypeKey("figure")).toBe("FIGURE");
  });

  it("hides import bookkeeping from document notes", () => {
    expect(visibleCsvNotes("Import CSV KlockoRadar\nPRODUCT_IDS:1,2\nFILE_HASH:abc")).toBe(
      "Import CSV KlockoRadar",
    );
  });
});
