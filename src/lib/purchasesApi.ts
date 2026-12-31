import { invoke } from "@tauri-apps/api/core";
import type { PurchaseDetail, PurchaseInput, PurchaseSummary } from "../types/purchase";

export async function listPurchases(limit = 100): Promise<PurchaseSummary[]> {
  return invoke<PurchaseSummary[]>("list_purchases", { limit });
}

export async function getPurchase(id: number): Promise<PurchaseDetail> {
  return invoke<PurchaseDetail>("get_purchase", { id });
}

export async function createPurchase(input: PurchaseInput): Promise<PurchaseDetail> {
  return invoke<PurchaseDetail>("create_purchase", { input });
}

export async function updatePurchaseMeta(
  id: number,
  input: { vendor: string | null; purchaseDate: string; notes: string | null },
): Promise<PurchaseDetail> {
  return invoke<PurchaseDetail>("update_purchase_meta", {
    id,
    vendor: input.vendor,
    purchaseDate: input.purchaseDate,
    notes: input.notes,
  });
}

export async function updatePurchaseItems(
  id: number,
  items: Array<{
    inventoryItemId: number;
    unitCostGrosze: number;
    conditionLabel: string | null;
  }>,
): Promise<PurchaseDetail> {
  return invoke<PurchaseDetail>("update_purchase_items", { id, items });
}

export async function deleteReceipt(id: number): Promise<void> {
  return invoke("delete_receipt", { id });
}
