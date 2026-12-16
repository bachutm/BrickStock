import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime } from "./date";

describe("formatDate", () => {
  it("formats ISO dates as DD.MM.RRRR", () => {
    expect(formatDate("2026-12-08")).toBe("08.12.2026");
  });

  it("rejects invalid dates", () => {
    expect(() => formatDate("08.12.2026")).toThrow(/RRRR-MM-DD/);
    expect(() => formatDate("2026-13-40")).toThrow(/niepoprawna/);
  });
});

describe("formatDateTime", () => {
  it("formats UTC sqlite datetime in local clock", () => {
    const out = formatDateTime("2026-12-11 10:03:00");
    expect(out).toMatch(/^\d{2}\.\d{2}\.2026 \d{2}:\d{2}$/);
  });
});
