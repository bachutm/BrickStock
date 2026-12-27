import { describe, expect, it } from "vitest";
import { marginTone } from "./marginTone";

describe("marginTone", () => {
  it("maps the BrickStock margin bands", () => {
    expect(marginTone(999)).toBe("low");
    expect(marginTone(1000)).toBe("ok");
    expect(marginTone(1500)).toBe("good");
    expect(marginTone(2500)).toBe("great");
    expect(marginTone(3500)).toBe("best");
  });
});
