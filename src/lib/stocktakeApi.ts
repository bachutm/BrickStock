import { invoke } from "@tauri-apps/api/core";

export type StocktakeSummary = {
  id: number;
  name: string;
  status: string;
  locationId: number | null;
  productType: string | null;
  sku: string | null;
  startedAt: string;
  docNumber: string | null;
  unchecked: number;
  found: number;
  missing: number;
  surplus: number;
};

export type StocktakeCount = {
  productId: number;
  sku: string;
  name: string;
  expectedQty: number;
  countedQty: number | null;
  expectedValueGrosze: number;
  countedValueGrosze: number | null;
};

export type StocktakeLine = {
  id: number;
  inventoryItemId: number | null;
  instanceNumber: string | null;
  productSku: string | null;
  productName: string | null;
  previousStatus: string | null;
  foundState: string;
  note: string | null;
  surplusSku: string | null;
  surplusName: string | null;
  surplusPriceGrosze: number | null;
};

export type StocktakeDetail = {
  summary: StocktakeSummary;
  lines: StocktakeLine[];
  counts: StocktakeCount[];
};

export function listStocktakes(): Promise<StocktakeSummary[]> {
  return invoke("list_stocktakes");
}

export function getStocktake(id: number): Promise<StocktakeDetail> {
  return invoke("get_stocktake", { id });
}

export function createStocktake(input: {
  name?: string;
  locationId: number;
}): Promise<StocktakeDetail> {
  return invoke("create_stocktake", {
    input: { name: input.name ?? "", locationId: input.locationId },
  });
}

export function setStocktakeCounts(
  stocktakeId: number,
  counts: Array<{ productId: number; countedQty: number }>,
): Promise<StocktakeDetail> {
  return invoke("set_stocktake_counts", { stocktakeId, counts });
}

export function markStocktakeLine(
  stocktakeId: number,
  code: string,
  foundState: string,
): Promise<StocktakeDetail> {
  return invoke("mark_stocktake_line", { stocktakeId, code, foundState });
}

export function addStocktakeSurplus(input: {
  stocktakeId: number;
  sku: string;
  name: string;
  productType?: string | null;
  priceGrosze: number;
}): Promise<StocktakeDetail> {
  return invoke("add_stocktake_surplus", { input });
}

export function approveStocktake(id: number): Promise<StocktakeDetail> {
  return invoke("approve_stocktake", { id });
}

export function cancelStocktake(id: number): Promise<StocktakeDetail> {
  return invoke("cancel_stocktake", { id });
}

export function undoStocktake(id: number): Promise<StocktakeDetail> {
  return invoke("undo_stocktake", { id });
}
