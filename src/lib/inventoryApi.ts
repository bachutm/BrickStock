import { invoke } from "@tauri-apps/api/core";
import type {
  InventoryCounts,
  InventoryCreateInput,
  InventoryItem,
  InventoryPhotoData,
  InventoryPhotoMeta,
  InventoryStatus,
  InventoryUpdateInput,
  PriceHistoryRow,
} from "../types/inventory";

export type InventoryListArgs = {
  query?: string;
  status?: InventoryStatus | "";
  productId?: number | null;
  locationId?: number | null;
  productType?: string;
  series?: string;
  conditionLabel?: string;
  hasPhotos?: boolean | null;
  sortBy?: string;
  sortDir?: "asc" | "desc";
};

export async function fetchInventoryCounts(): Promise<InventoryCounts> {
  return invoke<InventoryCounts>("inventory_counts");
}

export async function getInventoryItem(id: number): Promise<InventoryItem> {
  return invoke<InventoryItem>("get_inventory_item", { id });
}

export async function listInventory(args: InventoryListArgs = {}): Promise<InventoryItem[]> {
  return invoke<InventoryItem[]>("list_inventory", {
    args: {
      query: args.query || null,
      status: args.status || null,
      productId: args.productId ?? null,
      locationId: args.locationId ?? null,
      productType: args.productType || null,
      series: args.series || null,
      conditionLabel: args.conditionLabel || null,
      hasPhotos: args.hasPhotos ?? null,
      sortBy: args.sortBy ?? "instance_number",
      sortDir: args.sortDir ?? "asc",
    },
  });
}

export async function previewInstanceNumber(productId: number): Promise<string> {
  return invoke<string>("preview_instance_number", { productId });
}

export async function createInventoryItem(
  input: InventoryCreateInput,
): Promise<InventoryItem> {
  return invoke<InventoryItem>("create_inventory_item", { input });
}

export async function updateInventoryItem(
  id: number,
  input: InventoryUpdateInput,
): Promise<InventoryItem> {
  return invoke<InventoryItem>("update_inventory_item", { id, input });
}

export async function markPurchaseReceivedFree(purchaseId: number): Promise<void> {
  return invoke<void>("mark_purchase_received_free", { purchaseId });
}

export async function listItemPriceHistory(
  inventoryItemId: number,
): Promise<PriceHistoryRow[]> {
  return invoke<PriceHistoryRow[]>("list_item_price_history", { inventoryItemId });
}

export async function listProductPriceHistory(
  productId: number,
): Promise<PriceHistoryRow[]> {
  return invoke<PriceHistoryRow[]>("list_product_price_history", { productId });
}

export async function deleteInventoryItem(id: number): Promise<void> {
  return invoke<void>("delete_inventory_item", { id });
}

export async function listInventoryPhotos(
  inventoryItemId: number,
): Promise<InventoryPhotoMeta[]> {
  return invoke<InventoryPhotoMeta[]>("list_inventory_photos", { inventoryItemId });
}

export async function getInventoryPhoto(id: number): Promise<InventoryPhotoData> {
  return invoke<InventoryPhotoData>("get_inventory_photo", { id });
}

export type CatalogImage = {
  sku: string;
  mimeType: string;
  dataBase64: string;
};

export async function readCatalogImage(sku: string): Promise<CatalogImage | null> {
  return invoke<CatalogImage | null>("read_catalog_image", { sku });
}

export async function findCatalogImagePath(sku: string): Promise<string | null> {
  return invoke<string | null>("find_catalog_image_path", { sku });
}

export async function addInventoryPhoto(
  inventoryItemId: number,
  sourcePath: string,
): Promise<InventoryPhotoMeta> {
  return invoke<InventoryPhotoMeta>("add_inventory_photo", {
    inventoryItemId,
    sourcePath,
  });
}

export async function deleteInventoryPhoto(id: number): Promise<void> {
  return invoke<void>("delete_inventory_photo", { id });
}

export async function setInventoryDisplayPhoto(
  inventoryItemId: number,
  photoId: number | null,
): Promise<InventoryItem> {
  return invoke<InventoryItem>("set_inventory_display_photo", {
    inventoryItemId,
    photoId,
  });
}
