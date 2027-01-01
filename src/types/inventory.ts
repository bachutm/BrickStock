export type InventoryStatus = "IN_STOCK" | "RESERVED" | "SOLD" | "MISSING";

export type InventoryItem = {
  id: number;
  productId: number;
  productSku: string;
  productName: string;
  productSeries?: string | null;
  productType: string;
  instanceNumber: string;
  purchasePriceGrosze: number;
  purchaseDate: string | null;
  purchaseSource: string | null;
  conditionLabel: string | null;
  marketValueGrosze: number;
  locationId: number | null;
  locationName: string | null;
  status: InventoryStatus;
  notes: string | null;
  allocatedExtraGrosze: number;
  photoCount: number;
  firstPhotoId?: number | null;
  displayPhotoId?: number | null;
  productImagePath?: string | null;
  createdAt: string;
  updatedAt: string;
  blValueGrosze?: number | null;
  boValueGrosze?: number | null;
  blMinValueGrosze?: number | null;
  boMinValueGrosze?: number | null;
  blMaxValueGrosze?: number | null;
  boMaxValueGrosze?: number | null;
  receivedFree?: boolean;
  purchaseId?: number | null;
  productReleaseYear?: number | null;
  productPieceCount?: number | null;
};

/** Najwyższa sprzedaż z 6 miesięcy z BrickLink albo BrickOwl. */
export function soldMaxGrosze(
  blMaxGrosze: number | null | undefined,
  boMaxGrosze: number | null | undefined,
): number {
  return Math.max(blMaxGrosze ?? 0, boMaxGrosze ?? 0);
}

/** Większy zysk tylko gdy są obie wyceny BL i BO. */
export function betterProfitSource(
  purchaseGrosze: number,
  blValueGrosze: number | null | undefined,
  boValueGrosze: number | null | undefined,
): "bl" | "bo" | null {
  if (blValueGrosze == null || boValueGrosze == null) return null;
  if (blValueGrosze <= 0 || boValueGrosze <= 0) return null;
  const blProfit = blValueGrosze - purchaseGrosze;
  const boProfit = boValueGrosze - purchaseGrosze;
  if (blProfit === boProfit) return null;
  return blProfit > boProfit ? "bl" : "bo";
}

export type InventoryPhotoMeta = {
  id: number;
  inventoryItemId: number;
  fileName: string;
  mimeType: string;
  createdAt: string;
};

export type InventoryPhotoData = {
  id: number;
  inventoryItemId: number;
  fileName: string;
  mimeType: string;
  dataBase64: string;
  createdAt: string;
};

export type InventoryCreateInput = {
  productId: number;
  purchasePriceGrosze: number;
  purchaseDate: string | null;
  purchaseSource: string | null;
  conditionLabel: string | null;
  marketValueGrosze: number;
  locationId: number | null;
  status: InventoryStatus | null;
  notes: string | null;
};

export type InventoryUpdateInput = {
  purchasePriceGrosze: number;
  purchaseDate: string | null;
  purchaseSource: string | null;
  conditionLabel: string | null;
  marketValueGrosze: number;
  locationId: number | null;
  status: InventoryStatus;
  notes: string | null;
  receivedFree?: boolean;
};

export type PriceHistoryRow = {
  id: number;
  inventoryItemId: number;
  instanceNumber: string;
  productId: number;
  productSku: string;
  marketValueGrosze: number;
  recordedAt: string;
  note: string | null;
  origin: "manual" | "unknown" | "demo" | string;
};

export type InventoryCounts = {
  inStock: number;
  reserved: number;
  sold: number;
};

export function statusLabelKey(
  status: InventoryStatus,
): "status.inStock" | "status.sold" | "status.missing" {
  switch (status) {
    case "IN_STOCK":
    case "RESERVED":
      return "status.inStock";
    case "SOLD":
      return "status.sold";
    case "MISSING":
      return "status.missing";
  }
}

export function statusLabelKeyFromRaw(
  status: string | null | undefined,
): "status.inStock" | "status.sold" | "status.missing" | null {
  if (!status) return null;
  if (status === "SOLD") return "status.sold";
  if (status === "MISSING") return "status.missing";
  if (status === "IN_STOCK" || status === "RESERVED") return "status.inStock";
  return null;
}

/** @deprecated Prefer statusLabelKey + t() */
export function statusLabel(status: InventoryStatus): string {
  switch (status) {
    case "IN_STOCK":
    case "RESERVED":
      return "W magazynie";
    case "SOLD":
      return "Sprzedany";
    case "MISSING":
      return "Brak";
  }
}
