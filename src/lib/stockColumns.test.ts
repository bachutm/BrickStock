import { describe, expect, it } from "vitest";
import {
  STOCK_COLUMNS,
  STOCK_COLUMN_DEFAULTS,
  moveStockColumn,
  orderedVisibleStockColumns,
  reorderStockColumn,
  stockColumnsForPicker,
  visibleStockColumnCount,
} from "./stockColumns";

describe("stockColumns", () => {
  it("defaults to photos, sku, name, then instance", () => {
    expect(STOCK_COLUMNS.slice(0, 4)).toEqual(["photos", "sku", "name", "number"]);
  });

  it("counts visible columns", () => {
    expect(visibleStockColumnCount(STOCK_COLUMN_DEFAULTS)).toBe(11);
    expect(
      visibleStockColumnCount({ ...STOCK_COLUMN_DEFAULTS, photos: false, type: false }),
    ).toBe(9);
  });

  it("moves a column and keeps others", () => {
    const order = moveStockColumn(
      [
        "photos",
        "sku",
        "name",
        "number",
        "series",
        "type",
        "condition",
        "warehouse",
        "status",
        "purchase",
        "valuation",
      ],
      "name",
      -1,
    );
    expect(order[1]).toBe("name");
    expect(order[2]).toBe("sku");
  });

  it("inserts missing sku after photos", () => {
    expect(
      orderedVisibleStockColumns({
        visible: STOCK_COLUMN_DEFAULTS,
        order: ["photos", "name", "type"],
      })[1],
    ).toBe("sku");
  });

  it("lists visible columns in saved order", () => {
    expect(
      orderedVisibleStockColumns({
        visible: { ...STOCK_COLUMN_DEFAULTS, type: false },
        order: ["photos", "sku", "name", "number", "type"],
      }),
    ).toEqual([
      "photos",
      "sku",
      "name",
      "number",
      "series",
      "condition",
      "warehouse",
      "status",
      "purchase",
      "valuation",
    ]);
  });

  it("picker puts leftmost column at the top", () => {
    expect(stockColumnsForPicker(["sku", "name", "number"])[0]).toBe("sku");
  });

  it("reorders by drop target", () => {
    const next = reorderStockColumn(["photos", "name", "sku"], "sku", "photos");
    expect(next[0]).toBe("sku");
    expect(next[1]).toBe("photos");
  });
});
