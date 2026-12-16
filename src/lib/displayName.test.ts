import { describe, expect, it } from "vitest";
import { greetingKey } from "./displayName";

describe("greetingKey", () => {
  it("splits the day into four greetings", () => {
    expect(greetingKey(new Date(2026, 0, 1, 7))).toBe("dash.greet.morning");
    expect(greetingKey(new Date(2026, 0, 1, 14))).toBe("dash.greet.afternoon");
    expect(greetingKey(new Date(2026, 0, 1, 19))).toBe("dash.greet.evening");
    expect(greetingKey(new Date(2026, 0, 1, 23))).toBe("dash.greet.night");
    expect(greetingKey(new Date(2026, 0, 1, 3))).toBe("dash.greet.night");
  });
});
