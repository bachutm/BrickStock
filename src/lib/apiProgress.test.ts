import { describe, expect, it } from "vitest";
import { etaSeconds } from "./apiProgress";

describe("etaSeconds", () => {
  it("estimates remaining seconds from linear pace", () => {
    expect(etaSeconds(0, 2, 10, 2000)).toBe(8);
  });

  it("skips until a tick exists", () => {
    expect(etaSeconds(0, 0, 10, 2000)).toBeNull();
    expect(etaSeconds(0, 5, 5, 2000)).toBeNull();
  });
});
