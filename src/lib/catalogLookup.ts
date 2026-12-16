import type { ProductType } from "../types/product";
import { lookupCatalogSku, type CatalogLookupResult } from "./settingsApi";

export function skuLookupKeys(sku: string): string[] {
  const raw = sku.trim();
  if (!raw) return [];
  const keys = new Set<string>();
  const add = (value: string) => {
    const next = value.trim();
    if (next) keys.add(next.toLowerCase());
  };
  add(raw);
  const stripped = raw.replace(/^sku[\s_-]*/i, "");
  add(stripped);
  add(`SKU ${stripped}`);
  add(`SKU-${stripped}`);
  add(`SKU${stripped}`);
  if (/-\d+$/.test(stripped)) {
    add(stripped.replace(/-\d+$/, ""));
  } else {
    add(`${stripped}-1`);
  }
  return [...keys];
}

export function skusMatch(a: string, b: string): boolean {
  const other = new Set(skuLookupKeys(b));
  return skuLookupKeys(a).some((key) => other.has(key));
}

export type CatalogFill = {
  sku: string;
  name: string;
  productType: ProductType;
  series: string;
  releaseYear: string;
  pieceCount: string;
  source: string;
  imagePath: string | null;
};

function mapProductType(raw: string): ProductType {
  const kind = raw.toUpperCase();
  if (kind === "FIGURE") return "FIGURE";
  if (kind === "BOOK") return "BOOK";
  if (kind === "CATALOG") return "CATALOG";
  if (kind === "PART") return "PART";
  if (kind === "BOX" || kind === "ORIGINAL_BOX") return "BOX";
  if (kind === "GEAR") return "GEAR";
  if (kind === "INSTRUCTION") return "INSTRUCTION";
  if (kind.startsWith("CUSTOM:")) return kind;
  return "SET";
}

export async function fillFromCatalog(
  sku: string,
  productType?: string,
): Promise<CatalogFill> {
  const found: CatalogLookupResult = await lookupCatalogSku(sku, productType);
  return {
    sku: found.sku,
    name: found.name,
    productType: mapProductType(found.productType),
    series: found.series ?? "",
    releaseYear: found.releaseYear != null ? String(found.releaseYear) : "",
    pieceCount: found.pieceCount != null ? String(found.pieceCount) : "",
    source: found.source,
    imagePath: found.imagePath ?? null,
  };
}
