export type ProductType =
  | "SET"
  | "FIGURE"
  | "BOOK"
  | "CATALOG"
  | "PART"
  | "BOX"
  | "GEAR"
  | "INSTRUCTION"
  | string;

export type Product = {
  id: number;
  sku: string;
  name: string;
  productType: ProductType;
  series: string | null;
  releaseYear: number | null;
  pieceCount: number | null;
  imagePath: string | null;
  description: string | null;
  notes: string | null;
  wanted: boolean;
  wantedPriceGrosze: number | null;
  wantedQty: number;
  blPriceGrosze: number | null;
  blPriceFetchedAt: string | null;
  boPriceGrosze: number | null;
  boPriceFetchedAt: string | null;
  blMinPriceGrosze?: number | null;
  boMinPriceGrosze?: number | null;
  createdAt: string;
  updatedAt: string;
  inWarehouseCount?: number;
  soldCount?: number;
};

export type ProductInput = {
  sku: string;
  name: string;
  productType: ProductType;
  series: string | null;
  releaseYear: number | null;
  pieceCount: number | null;
  imagePath: string | null;
  description: string | null;
  notes: string | null;
  wanted?: boolean;
  wantedPriceGrosze?: number | null;
  wantedQty?: number | null;
};

export type ProductListArgs = {
  query?: string;
  productType?: ProductType | "";
  sortBy?: "sku" | "name" | "release_year" | "product_type" | "created_at";
  sortDir?: "asc" | "desc";
};

export function emptyProductInput(): ProductInput {
  return {
    sku: "",
    name: "",
    productType: "SET",
    series: null,
    releaseYear: null,
    pieceCount: null,
    imagePath: null,
    description: null,
    notes: null,
  };
}

/** 0 zł z cennika to brak sprzedaży, nie cena. */
export function quotedMarketGrosze(value: number | null | undefined): number | null {
  if (value == null || value <= 0) return null;
  return value;
}

export function isWantedDeal(row: Product): boolean {
  const target = row.wantedPriceGrosze;
  if (target == null || target <= 0) return false;
  const bl = quotedMarketGrosze(row.blPriceGrosze);
  const bo = quotedMarketGrosze(row.boPriceGrosze);
  return (bl != null && bl <= target) || (bo != null && bo <= target);
}

export function hasWantedMarketPrice(row: Product): boolean {
  return (
    quotedMarketGrosze(row.blPriceGrosze) != null ||
    quotedMarketGrosze(row.boPriceGrosze) != null
  );
}

export function wantedMarketLabel(
  row: Product,
  format: (grosze: number) => string,
): string {
  const parts: string[] = [];
  const bl = quotedMarketGrosze(row.blPriceGrosze);
  const bo = quotedMarketGrosze(row.boPriceGrosze);
  if (bl != null) parts.push(`BL ${format(bl)}`);
  if (bo != null) parts.push(`BO ${format(bo)}`);
  return parts.join(" · ") || "—";
}

export type WantedDealInfo = {
  source: "bl" | "bo";
  priceGrosze: number;
  targetGrosze: number;
  deltaGrosze: number;
};

/** Ile % poniżej celu (dodatnie = taniej). */
export function discountPct(priceGrosze: number | null, targetGrosze: number | null): number | null {
  if (priceGrosze == null || targetGrosze == null || targetGrosze <= 0) return null;
  return Math.round(((targetGrosze - priceGrosze) / targetGrosze) * 100);
}

export function formatDiscountPct(pct: number): string {
  if (pct > 0) return `−${pct}%`;
  if (pct < 0) return `+${Math.abs(pct)}%`;
  return "0%";
}

/** Najtańsze źródło, które bije cenę docelową. */
export function wantedDealInfo(row: Product): WantedDealInfo | null {
  const target = row.wantedPriceGrosze;
  if (target == null) return null;
  const hits: Array<{ source: "bl" | "bo"; price: number }> = [];
  const bl = quotedMarketGrosze(row.blPriceGrosze);
  const bo = quotedMarketGrosze(row.boPriceGrosze);
  if (bl != null && bl <= target) hits.push({ source: "bl", price: bl });
  if (bo != null && bo <= target) hits.push({ source: "bo", price: bo });
  if (hits.length === 0) return null;
  hits.sort((a, b) => a.price - b.price);
  const best = hits[0];
  if (!best) return null;
  return {
    source: best.source,
    priceGrosze: best.price,
    targetGrosze: target,
    deltaGrosze: target - best.price,
  };
}

/** Najtańsze źródło tylko gdy są obie ceny BL i BO. */
export function isCheapestWanted(row: Product, source: "bl" | "bo"): boolean {
  const bl = quotedMarketGrosze(row.blPriceGrosze);
  const bo = quotedMarketGrosze(row.boPriceGrosze);
  if (bl == null || bo == null) return false;
  const price = source === "bl" ? bl : bo;
  return price <= bl && price <= bo;
}

export {
  customProductTypeName,
  productTypeLabelKey,
} from "../lib/productTypes";

/** @deprecated Prefer productTypeLabelKey + t() */
export function productTypeLabel(type: ProductType): string {
  if (type === "FIGURE") return "Figurka";
  if (type === "PART") return "Część";
  if (type === "BOOK") return "Książka";
  if (type === "CATALOG") return "Katalog";
  if (type === "BOX") return "Pudełko";
  if (type === "GEAR") return "Gadżet";
  if (type === "INSTRUCTION") return "Instrukcja";
  if (typeof type === "string" && type.toUpperCase().startsWith("CUSTOM:")) {
    return type.slice("CUSTOM:".length) || type;
  }
  return "Zestaw";
}
