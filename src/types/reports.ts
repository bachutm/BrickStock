import type { PurchaseSummary } from "./purchase";
import type { SaleSummary } from "./sale";

export type DashboardStats = {
  productCount: number;
  inWarehouseCount: number;
  soldCount: number;
  stockPurchaseValueGrosze: number;
  stockMarketValueGrosze: number;
  unrealizedSpreadGrosze: number;
  realizedProfitGrosze: number;
  recentPurchases: PurchaseSummary[];
  recentSales: SaleSummary[];
};

export type ChannelStat = {
  channel: string;
  salesCount: number;
  revenueGrosze: number;
  resultGrosze: number;
};

export type FinancialReport = {
  locationId: number | null;
  locationName: string | null;
  stockPurchaseValueGrosze: number;
  stockMarketValueGrosze: number;
  unrealizedSpreadGrosze: number;
  realizedProfitGrosze: number;
  salesCount: number;
  salesRevenueGrosze: number;
  salesCommissionGrosze: number;
  salesShippingGrosze: number;
  salesPackagingGrosze: number;
  salesOtherGrosze: number;
  inWarehouseCount: number;
  soldCount: number;
  byChannel: ChannelStat[];
};

export type WarehouseReportRow = {
  locationId: number | null;
  locationName: string;
  inWarehouseCount: number;
  soldCount: number;
  stockPurchaseValueGrosze: number;
  stockMarketValueGrosze: number;
  unrealizedSpreadGrosze: number;
  realizedProfitGrosze: number;
  salesCount: number;
  salesRevenueGrosze: number;
};

export type StockMovementRow = {
  id: number;
  inventoryItemId: number;
  instanceNumber: string;
  productSku: string;
  productName: string;
  movementType: string;
  fromStatus: string | null;
  toStatus: string | null;
  fromLocationId?: number | null;
  fromLocationName: string | null;
  toLocationId?: number | null;
  toLocationName: string | null;
  referenceType: string | null;
  referenceId: number | null;
  isCsvImport: boolean;
  note: string | null;
  createdAt: string;
  docNumber?: string | null;
};

export function movementTypeLabelKey(
  type: string,
):
  | "move.purchase"
  | "move.sale"
  | "move.location"
  | "move.status"
  | "move.adjust"
  | "move.priceAdjust"
  | null {
  switch (type) {
    case "PURCHASE":
      return "move.purchase";
    case "SALE":
      return "move.sale";
    case "LOCATION_CHANGE":
      return "move.location";
    case "STATUS_CHANGE":
      return "move.status";
    case "ADJUSTMENT":
      return "move.adjust";
    default:
      return null;
  }
}

export function isValuationMove(row: {
  movementType: string;
  referenceType: string | null;
  note: string | null;
}): boolean {
  if (row.movementType !== "ADJUSTMENT") return false;
  if (row.referenceType === "market_value") return true;
  const note = row.note ?? "";
  return /wycena|market_value|BrickLink|BrickOwl/i.test(note);
}

export function isPriceAdjustment(row: {
  movementType: string;
  referenceType: string | null;
  note: string | null;
}): boolean {
  if (row.movementType !== "ADJUSTMENT") return false;
  if (isValuationMove(row)) return false;
  const note = row.note ?? "";
  return /korekta cenowa|price.?adjust/i.test(note);
}

export function isOrdinaryAdjustment(row: {
  movementType: string;
  referenceType: string | null;
  note: string | null;
}): boolean {
  return (
    row.movementType === "ADJUSTMENT" &&
    row.referenceType !== "stocktake" &&
    !isValuationMove(row) &&
    !isPriceAdjustment(row)
  );
}

export function isStocktakeMove(row: { referenceType: string | null }): boolean {
  return row.referenceType === "stocktake";
}

export function movementDocLabel(
  row: Pick<StockMovementRow, "docNumber" | "note">,
): string | null {
  const fromCol = row.docNumber?.trim();
  if (fromCol) return fromCol;
  const match = /^(PZ|MM|WZ|PR|KR)\s+\d+\/\d{4}/i.exec((row.note ?? "").trim());
  return match ? match[0].toUpperCase() : null;
}

export function mmLabel(fromName: string | null, toName: string | null): string {
  return `MM- ${fromName ?? "—"} · MM+ ${toName ?? "—"}`;
}

/** @deprecated Prefer movementTypeLabelKey + t() */
export function movementTypeLabel(type: string): string {
  switch (type) {
    case "PURCHASE":
      return "Zakup";
    case "SALE":
      return "Sprzedaż";
    case "LOCATION_CHANGE":
      return "Zmiana lokalizacji";
    case "STATUS_CHANGE":
      return "Zmiana statusu";
    case "ADJUSTMENT":
      return "Korekta";
    default:
      return type;
  }
}
