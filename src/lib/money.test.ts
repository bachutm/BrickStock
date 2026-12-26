import { describe, expect, it } from "vitest";
import { allocateExtra, convertGrosze, formatMoney, limitMoneyDraft, parseMoney } from "./money";

describe("formatMoney", () => {
  it("formats minor units with currency suffix", () => {
    expect(formatMoney(0, "PLN")).toBe("0,00 zł");
    expect(formatMoney(100, "PLN")).toBe("1,00 zł");
    expect(formatMoney(123456, "EUR")).toBe("1 234,56 €");
    expect(formatMoney(100_000_000, "USD")).toBe("1 000 000,00 $");
    expect(formatMoney(-5, "GBP")).toBe("-0,05 £");
    expect(formatMoney(199, "CZK")).toBe("1,99 Kč");
  });

  it("rejects fractional grosze", () => {
    expect(() => formatMoney(1.5, "PLN")).toThrow(/groszy/);
  });
});

describe("parseMoney", () => {
  it("parses money text to minor units", () => {
    expect(parseMoney("12,50")).toBe(1250);
    expect(parseMoney("1 234,56 zł")).toBe(123456);
    expect(parseMoney("100 zł")).toBe(10000);
    expect(parseMoney("100zł")).toBe(10000);
    expect(parseMoney("12,50 zł.")).toBe(1250);
    expect(parseMoney("12,50 ZŁ")).toBe(1250);
    expect(parseMoney("10 EUR")).toBe(1000);
    expect(parseMoney("$12.50")).toBe(1250);
    expect(parseMoney("10")).toBe(1000);
  });

  it("rejects bad input", () => {
    expect(parseMoney("")).toBe("err.amountRequired");
    expect(parseMoney("abc")).toBe("err.amountFormat");
    expect(parseMoney("-1")).toBe("err.amountRange");
    expect(parseMoney("-0,01")).toBe("err.amountRange");
    expect(parseMoney("100000000")).toBe("err.amountRange");
    expect(parseMoney("9".repeat(40))).toBe("err.amountRange");
  });
});

describe("limitMoneyDraft", () => {
  it("drops a trailing currency and keeps the number", () => {
    expect(limitMoneyDraft("100 zł")).toBe("100");
    expect(limitMoneyDraft("12,50 zł")).toBe("12,50");
    expect(limitMoneyDraft("1 234,56 €")).toBe("1 234,56");
  });
});

describe("convertGrosze", () => {
  it("rounds converted minor units", () => {
    expect(convertGrosze(10_000, 0.25)).toBe(2_500);
    expect(convertGrosze(100, 4)).toBe(400);
    expect(convertGrosze(1, 0.5)).toBe(1);
  });
});

describe("allocateExtra", () => {
  it("splits shipping by value and keeps the exact sum", () => {
    const shares = allocateExtra([20_000, 20_000, 5_000], 1_500);
    expect(shares).toEqual([667, 667, 166]);
    expect(shares.reduce((sum, value) => sum + value, 0)).toBe(1_500);
  });

  it("splits equally when prices are zero", () => {
    expect(allocateExtra([0, 0, 0], 10)).toEqual([4, 3, 3]);
  });
});
