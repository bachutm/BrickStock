export type PurchaseSummary = {
  id: number;
  vendor: string | null;
  purchaseDate: string;
  orderNumber: string | null;
  extraCostsGrosze: number;
  notes: string | null;
  itemCount: number;
  itemsTotalGrosze: number;
  createdAt: string;
};

export type PurchaseItemRow = {
  id: number;
  purchaseId: number;
  productId: number;
  productSku: string;
  productName: string;
  inventoryItemId: number;
  instanceNumber: string;
  unitCostGrosze: number;
  allocatedExtraGrosze: number;
  conditionLabel?: string | null;
  productType?: string;
  imagePath?: string | null;
  status?: string;
};

export type PurchaseDetail = {
  purchase: PurchaseSummary;
  items: PurchaseItemRow[];
  locationName?: string | null;
};

export type PurchaseLineInput = {
  productId: number;
  quantity: number;
  unitCostsGrosze: number[];
};

export type PurchaseInput = {
  vendor: string | null;
  purchaseDate: string;
  orderNumber: string | null;
  extraCostsGrosze: number;
  notes: string | null;
  locationId: number;
  conditionLabel?: string | null;
  lines: PurchaseLineInput[];
};
