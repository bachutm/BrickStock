import { describe, expect, it } from "vitest";
import { busyEtaLabel, etaSeconds } from "./apiProgress";

describe("etaSeconds", () => {
  it("estimates remaining seconds from linear pace", () => {
    expect(etaSeconds(0, 2, 10, 2000)).toBe(8);
  });

  it("skips until a tick exists", () => {
    expect(etaSeconds(0, 0, 10, 2000)).toBeNull();
    expect(etaSeconds(0, 5, 5, 2000)).toBeNull();
  });
});

describe("busyEtaLabel", () => {
  it("returns remaining seconds once pace is known", () => {
    expect(busyEtaLabel(0, 2, 10, 2000)).toEqual({ kind: "eta", seconds: 8 });
  });

  it("waits when progress cannot estimate yet", () => {
    expect(busyEtaLabel(null, 2, 10, 2000)).toBeNull();
    expect(busyEtaLabel(0, 0, 10, 2000)).toEqual({ kind: "wait" });
    expect(busyEtaLabel(0, undefined, undefined, 2000)).toEqual({ kind: "wait" });
  });
});
