import { describe, expect, it } from "vitest";
import { countryFlagEmoji, countryName } from "./country";

describe("country", () => {
  it("builds a flag from an ISO code", () => {
    expect(countryFlagEmoji("pl")).toBe("🇵🇱");
    expect(countryFlagEmoji("DE")).toBe("🇩🇪");
    expect(countryFlagEmoji("x")).toBe("");
  });

  it("resolves a display name", () => {
    expect(countryName("PL")).toBe("Polska");
    expect(countryName("xx")).toBe("XX");
  });
});
