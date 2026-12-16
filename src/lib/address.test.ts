import { describe, expect, it } from "vitest";
import { formatPostalAddress } from "./address";

describe("formatPostalAddress", () => {
  it("joins structured fields without a flag", () => {
    expect(
      formatPostalAddress({
        street: "ul. Test 1",
        postalCode: "00-001",
        city: "Warszawa",
        country: "PL",
      }),
    ).toBe("ul. Test 1, 00-001 Warszawa, Polska");
  });

  it("falls back to the freeform line", () => {
    expect(formatPostalAddress({ address: "stary adres" })).toBe("stary adres");
  });
});
