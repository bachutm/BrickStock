import { describe, expect, it } from "vitest";
import { code39Encodable, code39Svg } from "./code39";

describe("code39", () => {
  it("encodes instance numbers", () => {
    expect(code39Encodable("75301.001")).toBe(true);
    expect(code39Encodable("hello!")).toBe(false);
    const svg = code39Svg("75301.001");
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg.includes("<rect")).toBe(true);
  });
});
