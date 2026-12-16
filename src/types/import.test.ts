import { describe, expect, it } from "vitest";
import { actionLabel, formatImportResult, type ImportResult } from "./import";

describe("formatImportResult", () => {
  it("formats counters", () => {
    const result: ImportResult = {
      rowsRead: 73,
      productsCreated: 70,
      productsUpdated: 3,
      itemsCreated: 80,
      wishlistRows: 7,
      skippedRows: 0,
      purchaseId: 12,
      createdProductIds: [1, 2, 3],
    };
    expect(formatImportResult(result)).toContain("Wiersze: 73");
    expect(formatImportResult(result)).toContain("egzemplarze +80");
  });
});

describe("actionLabel", () => {
  it("maps actions", () => {
    expect(actionLabel("magazyn")).toBe("Do magazynu");
    expect(actionLabel("katalog")).toBe("Tylko katalog");
  });
});
