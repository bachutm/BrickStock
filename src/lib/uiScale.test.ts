import { describe, expect, it } from "vitest";
import { resolveUiZoom } from "./uiScale";

describe("uiScale", () => {
  it("keeps discrete percents and fits auto to the window", () => {
    expect(resolveUiZoom(100)).toBe(1);
    expect(resolveUiZoom(125)).toBe(1.25);
    expect(resolveUiZoom("auto", 1280, 800)).toBe(1);
    expect(resolveUiZoom("auto", 640, 400)).toBe(0.75);
    expect(resolveUiZoom("auto", 2560, 1600)).toBe(1.5);
    expect(resolveUiZoom("auto", 1920, 400)).toBe(0.75);
  });
});
