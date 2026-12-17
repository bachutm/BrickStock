import { describe, expect, it } from "vitest";
import { locationLabel } from "./locationLabel";

describe("locationLabel", () => {
  it("puts the warehouse number before the name", () => {
    expect(locationLabel({ code: "1", name: "Dom" })).toBe("1 · Dom");
    expect(locationLabel({ code: "  ", name: "Dom" })).toBe("Dom");
  });
});
