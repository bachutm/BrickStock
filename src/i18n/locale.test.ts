import { describe, expect, it } from "vitest";
import { isLocale, localeLabel } from "./locale";
import { de } from "./messages/de";
import { en } from "./messages/en";
import { pl } from "./messages/pl";

describe("i18n", () => {
  it("keeps locale tables in sync", () => {
    const keys = Object.keys(pl).sort();
    expect(Object.keys(en).sort()).toEqual(keys);
    expect(Object.keys(de).sort()).toEqual(keys);
  });

  it("recognizes locales", () => {
    expect(isLocale("pl")).toBe(true);
    expect(isLocale("en")).toBe(true);
    expect(isLocale("de")).toBe(true);
    expect(isLocale("fr")).toBe(false);
    expect(localeLabel("en")).toBe("English");
  });
});
