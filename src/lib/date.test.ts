import { describe, expect, it } from "vitest";
import { addCalendarMonths, formatDate, formatDateTime, halfYearPassed, priceAge, vatFreeSaleDate } from "./date";

describe("formatDate", () => {
  it("formats ISO dates as DD.MM.RRRR", () => {
    expect(formatDate("2026-12-08")).toBe("08.12.2026");
  });

  it("rejects invalid dates", () => {
    expect(() => formatDate("08.12.2026")).toThrow(/RRRR-MM-DD/);
    expect(() => formatDate("2026-13-40")).toThrow(/niepoprawna/);
  });
});

describe("vatFreeSaleDate", () => {
  it("adds six calendar months and clamps the day", () => {
    expect(vatFreeSaleDate("2026-12-31")).toBe("2027-06-30");
    expect(addCalendarMonths("2026-01-31", 1)).toBe("2026-02-28");
  });

  it("is red before the date and green on that day", () => {
    expect(halfYearPassed("2026-12-31", "2026-12-31")).toBe(false);
    expect(halfYearPassed("2026-12-31", "2027-06-29")).toBe(false);
    expect(halfYearPassed("2026-12-31", "2027-06-30")).toBe(true);
  });
});

describe("priceAge", () => {
  const now = Date.parse("2026-12-31T12:00:00.000Z");

  it("uses seconds under one minute", () => {
    expect(priceAge("2026-12-31T11:59:20.000Z", now)).toEqual({ unit: "sec", n: 40 });
  });

  it("uses minutes under one hour", () => {
    expect(priceAge("2026-12-31T11:15:00.000Z", now)).toEqual({ unit: "min", n: 45 });
  });

  it("uses hours under one day", () => {
    expect(priceAge("2026-12-31T08:00:00.000Z", now)).toEqual({ unit: "hour", n: 4 });
  });

  it("uses days from one day", () => {
    expect(priceAge("2026-12-29T12:00:00.000Z", now)).toEqual({ unit: "day", n: 2 });
  });
});

describe("formatDateTime", () => {
  it("formats UTC sqlite datetime in local clock", () => {
    const out = formatDateTime("2026-12-11 10:03:00");
    expect(out).toMatch(/^\d{2}\.\d{2}\.2026 \d{2}:\d{2}$/);
  });
});
