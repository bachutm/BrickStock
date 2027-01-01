import { invoke } from "@tauri-apps/api/core";
import type { PurchaseDetail } from "../types/purchase";

export type ReceiptLine = {
  productId?: number | null;
  sku?: string | null;
  name?: string | null;
  productType?: string | null;
  series?: string | null;
  releaseYear?: number | null;
  pieceCount?: number | null;
  quantity: number;
  unitCostGrosze: number;
  unitCostsGrosze?: number[];
  conditionLabel?: string | null;
  description?: string | null;
  imagePath?: string | null;
  marketValueGrosze?: number | null;
};

export type ReceiptInput = {
  productId?: number | null;
  sku?: string | null;
  name?: string | null;
  productType?: string | null;
  series?: string | null;
  releaseYear?: number | null;
  pieceCount?: number | null;
  quantity: number;
  unitCostGrosze: number;
  unitCostsGrosze?: number[];
  locationId: number;
  purchaseDate: string;
  vendor?: string | null;
  notes?: string | null;
  conditionLabel?: string | null;
  extraCostsGrosze?: number;
  description?: string | null;
  imagePath?: string | null;
  lines?: ReceiptLine[];
  receivedFree?: boolean;
};

export async function createReceipt(input: ReceiptInput): Promise<PurchaseDetail> {
  return invoke<PurchaseDetail>("create_receipt", { input });
}
