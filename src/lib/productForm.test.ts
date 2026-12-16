import { describe, expect, it } from "vitest";
import { emptyForm, parseProductForm } from "./productForm";

describe("parseProductForm", () => {
  it("builds product input from filled form", () => {
    const form = {
      ...emptyForm(),
      sku: " 75301 ",
      name: " X-Wing ",
      productType: "SET" as const,
      series: "Star Wars",
      releaseYear: "2021",
      pieceCount: "185",
    };
    expect(parseProductForm(form)).toEqual({
      sku: "75301",
      name: "X-Wing",
      productType: "SET",
      series: "Star Wars",
      releaseYear: 2021,
      pieceCount: 185,
      imagePath: null,
      description: null,
      notes: null,
    });
  });

  it("rejects blank sku", () => {
    expect(parseProductForm({ ...emptyForm(), name: "Test" })).toBe("err.skuForm");
  });
});
