import { describe, expect, it } from "vitest";
import { itemDetailSlot } from "./modalSlot";
import {
  closeWarehousePreview,
  openWarehousePreview,
  warehousePreviewSku,
} from "./warehousePreview";

describe("warehousePreview", () => {
  it("keeps one product preview and closes the instance card on sku change", () => {
    closeWarehousePreview();
    const closed: string[] = [];
    itemDetailSlot.take(() => closed.push("card"));
    openWarehousePreview("75478");
    expect(warehousePreviewSku()).toBe("75478");
    expect(closed).toEqual([]);
    openWarehousePreview("75478");
    expect(closed).toEqual([]);
    openWarehousePreview("21318");
    expect(warehousePreviewSku()).toBe("21318");
    expect(closed).toEqual(["card"]);
    closeWarehousePreview();
    expect(warehousePreviewSku()).toBeNull();
  });
});
