import { describe, expect, it } from "vitest";
import { computeRealizedResult } from "./sale";

describe("computeRealizedResult", () => {
  it("matches domain formula", () => {
    expect(
      computeRealizedResult({
        salePriceGrosze: 25_000,
        purchasePriceGrosze: 10_000,
        commissionGrosze: 2_500,
        shippingCostGrosze: 1_000,
        packagingCostGrosze: 200,
        otherCostsGrosze: 300,
      }),
    ).toBe(11_000);
  });

  it("can be a loss", () => {
    expect(
      computeRealizedResult({
        salePriceGrosze: 1_000,
        purchasePriceGrosze: 2_000,
        commissionGrosze: 0,
        shippingCostGrosze: 0,
        packagingCostGrosze: 0,
        otherCostsGrosze: 0,
      }),
    ).toBe(-1_000);
  });
});
