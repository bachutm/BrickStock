import { describe, expect, it } from "vitest";
import { warehouseViewKey } from "./profileSession";

describe("warehouseViewKey", () => {
  it("changes when the profile changes so the previous collection unmounts", () => {
    expect(warehouseViewKey("a")).not.toBe(warehouseViewKey("b"));
    expect(warehouseViewKey("a")).toBe("a");
  });
});
