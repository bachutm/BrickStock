import { invoke } from "@tauri-apps/api/core";

export type BricklinkOrder = {
  orderId: string;
  dateOrdered: string;
  buyerName: string;
  sellerName: string;
  storeName: string;
  status: string;
  totalCount: number;
  uniqueCount: number;
  currency: string;
  subtotalGrosze: number | null;
  shippingGrosze: number | null;
  grandtotalGrosze: number | null;
};

export type BricklinkOrderItem = {
  sku: string;
  name: string;
  productType: string;
  quantity: number;
  newOrUsed: string;
  completeness: string;
  unitPriceGrosze: number | null;
  imageUrl: string;
};

export type BricklinkOrderMessage = {
  subject: string;
  body: string;
  from: string;
  to: string;
  dateSent: string;
};

export type BricklinkStoreItem = {
  inventoryId: number;
  sku: string;
  name: string;
  productType: string;
  quantity: number;
  newOrUsed: string;
  completeness: string;
  unitPriceGrosze: number | null;
};

export type BricklinkStoreWrite = {
  sku: string;
  productType: string;
  quantity: number;
  unitPriceGrosze: number;
  conditionLabel: string | null;
};

export type BricklinkStockPrice = {
  minGrosze: number | null;
  avgGrosze: number | null;
  maxGrosze: number | null;
  newOrUsed: string;
};

export type BricklinkSuperset = {
  sku: string;
  name: string;
  productType: string;
  quantity: number;
};

export type BricklinkFeedback = {
  feedbackId: number;
  orderId: string;
  from: string;
  to: string;
  dateRated: string;
  rating: number;
  ratingOfBs: string;
  comment: string;
  reply: string;
};

export type BricklinkSaved<T> = {
  rows: T;
  fetchedAt: string | null;
};

export type BricklinkMemberRatings = {
  username: string;
  praise: number;
  neutral: number;
  complaint: number;
  feedbackRating: number;
  receivedCount: number;
  storePraisePct: number | null;
  awardBrick: string;
};

export async function listBricklinkOrders(direction: "in" | "out"): Promise<BricklinkOrder[]> {
  return invoke<BricklinkOrder[]>("list_bricklink_orders", { direction });
}

export async function listBricklinkSavedOrders(
  direction: "in" | "out",
): Promise<BricklinkSaved<BricklinkOrder[]>> {
  return invoke<BricklinkSaved<BricklinkOrder[]>>("list_bricklink_saved_orders", { direction });
}

export async function getBricklinkOrder(orderId: string): Promise<BricklinkOrder> {
  return invoke<BricklinkOrder>("get_bricklink_order", { orderId });
}

export async function getBricklinkOrderItems(orderId: string): Promise<BricklinkOrderItem[]> {
  return invoke<BricklinkOrderItem[]>("get_bricklink_order_items", { orderId });
}

export async function getBricklinkOrderMessages(orderId: string): Promise<BricklinkOrderMessage[]> {
  return invoke<BricklinkOrderMessage[]>("get_bricklink_order_messages", { orderId });
}

export async function listBricklinkImported(): Promise<string[]> {
  return invoke<string[]>("list_bricklink_imported");
}

export async function markBricklinkImported(
  direction: "in" | "out",
  orderId: string,
): Promise<string[]> {
  return invoke<string[]>("mark_bricklink_imported", { direction, orderId });
}

export async function listBricklinkStore(): Promise<BricklinkStoreItem[]> {
  return invoke<BricklinkStoreItem[]>("list_bricklink_store");
}

export async function listBricklinkSavedStore(): Promise<BricklinkSaved<BricklinkStoreItem[]>> {
  return invoke<BricklinkSaved<BricklinkStoreItem[]>>("list_bricklink_saved_store");
}

export async function createBricklinkStoreItem(
  input: BricklinkStoreWrite,
): Promise<BricklinkStoreItem> {
  return invoke<BricklinkStoreItem>("create_bricklink_store_item", { input });
}

export async function updateBricklinkStoreItem(
  inventoryId: number,
  quantityDelta: number | null,
  unitPriceGrosze: number | null,
): Promise<BricklinkStoreItem> {
  return invoke<BricklinkStoreItem>("update_bricklink_store_item", {
    inventoryId,
    quantityDelta,
    unitPriceGrosze,
  });
}

export async function deleteBricklinkStoreItem(inventoryId: number): Promise<void> {
  return invoke<void>("delete_bricklink_store_item", { inventoryId });
}

export async function lookupBricklinkStockPrice(
  sku: string,
  productType?: string | null,
  conditionLabel?: string | null,
): Promise<BricklinkStockPrice> {
  return invoke<BricklinkStockPrice>("lookup_bricklink_stock_price", {
    sku,
    productType: productType ?? null,
    conditionLabel: conditionLabel ?? null,
  });
}

export async function lookupBricklinkSupersets(
  sku: string,
  productType?: string | null,
): Promise<BricklinkSuperset[]> {
  return invoke<BricklinkSuperset[]>("lookup_bricklink_supersets", {
    sku,
    productType: productType ?? null,
  });
}

export async function listBricklinkFeedback(direction: "in" | "out"): Promise<BricklinkFeedback[]> {
  return invoke<BricklinkFeedback[]>("list_bricklink_feedback", { direction });
}

export async function listBricklinkSavedFeedback(
  direction: "in" | "out",
): Promise<BricklinkSaved<BricklinkFeedback[]>> {
  return invoke<BricklinkSaved<BricklinkFeedback[]>>("list_bricklink_saved_feedback", { direction });
}

export async function listBricklinkSavedRatings(): Promise<
  BricklinkSaved<BricklinkMemberRatings | null>
> {
  return invoke<BricklinkSaved<BricklinkMemberRatings | null>>("list_bricklink_saved_ratings");
}

export async function fetchBricklinkMemberRatings(): Promise<BricklinkMemberRatings> {
  return invoke<BricklinkMemberRatings>("fetch_bricklink_member_ratings");
}

export async function postBricklinkFeedback(
  orderId: string,
  rating: number,
  comment: string,
): Promise<BricklinkFeedback> {
  return invoke<BricklinkFeedback>("post_bricklink_feedback", { orderId, rating, comment });
}

export async function replyBricklinkFeedback(feedbackId: number, reply: string): Promise<void> {
  return invoke<void>("reply_bricklink_feedback", { feedbackId, reply });
}
