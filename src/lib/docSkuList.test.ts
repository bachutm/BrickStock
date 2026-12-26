import { describe, expect, it } from "vitest";
import { compactDocLines } from "./docSkuList";

describe("compactDocLines", () => {
  it("keeps short lists intact", () => {
    expect(compactDocLines(["a", "b"])).toEqual({ shown: ["a", "b"], extra: 0 });
  });

  it("caps a large CSV purchase at three lines", () => {
    const lines = Array.from({ length: 277 }, (_, i) => i);
    expect(compactDocLines(lines)).toEqual({ shown: [0, 1, 2], extra: 274 });
  });
});
