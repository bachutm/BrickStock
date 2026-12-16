import { describe, expect, it } from "vitest";
import { resolveTheme } from "./theme";

describe("resolveTheme", () => {
  it("forces light/dark preference", () => {
    expect(resolveTheme("light")).toBe("light");
    expect(resolveTheme("dark")).toBe("dark");
  });

  it("auto uses daytime/nighttime", () => {
    expect(resolveTheme("auto", new Date("2026-03-08T10:00:00"))).toBe("light");
    expect(resolveTheme("auto", new Date("2026-03-08T22:00:00"))).toBe("dark");
  });

  it("keeps seasonal skins", () => {
    expect(resolveTheme("xmas")).toBe("xmas");
    expect(resolveTheme("halloween")).toBe("halloween");
    expect(resolveTheme("starwars")).toBe("starwars");
  });
});
