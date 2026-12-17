import { afterEach, describe, expect, it, vi } from "vitest";
import { isStarWarsUnlocked, loadThemePreference, resetThemeAfterWipe, resolveTheme } from "./theme";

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

describe("resetThemeAfterWipe", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("drops the star wars unlock and stores auto", () => {
    const mem = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => mem.get(key) ?? null,
      setItem: (key: string, value: string) => mem.set(key, value),
      removeItem: (key: string) => mem.delete(key),
    });
    vi.stubGlobal("document", { documentElement: { dataset: {}, style: {} } });
    vi.stubGlobal("window", { dispatchEvent: () => true });
    localStorage.setItem("lego-warehouse-starwars", "1");
    localStorage.setItem("lego-warehouse-theme", "starwars");
    resetThemeAfterWipe();
    expect(isStarWarsUnlocked()).toBe(false);
    expect(loadThemePreference()).toBe("auto");
  });
});
