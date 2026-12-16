import type { Product, ProductInput, ProductType } from "../types/product";

export type ProductFormState = {
  sku: string;
  name: string;
  productType: ProductType;
  series: string;
  releaseYear: string;
  pieceCount: string;
  imagePath: string;
  description: string;
  notes: string;
};

export function formFromProduct(product: Product): ProductFormState {
  return {
    sku: product.sku,
    name: product.name,
    productType: product.productType,
    series: product.series ?? "",
    releaseYear: product.releaseYear?.toString() ?? "",
    pieceCount: product.pieceCount?.toString() ?? "",
    imagePath: product.imagePath ?? "",
    description: product.description ?? "",
    notes: product.notes ?? "",
  };
}

export function emptyForm(): ProductFormState {
  return {
    sku: "",
    name: "",
    productType: "SET",
    series: "",
    releaseYear: "",
    pieceCount: "",
    imagePath: "",
    description: "",
    notes: "",
  };
}

export function parseProductForm(form: ProductFormState): ProductInput | string {
  const sku = form.sku.trim();
  const name = form.name.trim();
  if (!sku) return "err.skuForm";
  if (!name) return "err.nameRequired";

  let releaseYear: number | null = null;
  if (form.releaseYear.trim()) {
    const year = Number(form.releaseYear);
    if (!Number.isInteger(year) || year < 1932 || year > 2100) {
      return "err.yearRange";
    }
    releaseYear = year;
  }

  let pieceCount: number | null = null;
  if (form.pieceCount.trim()) {
    const pieces = Number(form.pieceCount);
    if (!Number.isInteger(pieces) || pieces < 0) {
      return "err.piecesNonneg";
    }
    pieceCount = pieces;
  }

  return {
    sku,
    name,
    productType: form.productType,
    series: form.series.trim() || null,
    releaseYear,
    pieceCount,
    imagePath: form.imagePath.trim() || null,
    description: form.description.trim() || null,
    notes: form.notes.trim() || null,
  };
}
