export type CustomerView = {
  id: number;
  name: string;
  nick: string | null;
  company: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  country: string | null;
  shippingNote: string | null;
  nip: string | null;
  notes: string | null;
  banned: boolean;
  createdAt: string;
};

export type CustomerDraft = {
  name: string;
  nick: string | null;
  company: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  country: string | null;
  shippingNote: string | null;
  nip: string | null;
  notes: string | null;
};

export type SaleSummary = {
  id: number;
  saleDate: string;
  channel: string | null;
  notes: string | null;
  inventoryItemId: number;
  instanceNumber: string;
  productSku: string;
  productName: string;
  salePriceGrosze: number;
  commissionGrosze: number;
  shippingCostGrosze: number;
  packagingCostGrosze: number;
  otherCostsGrosze: number;
  purchasePriceGrosze: number;
  resultGrosze: number;
  createdAt: string;
  customerId: number | null;
  issueNumber: string | null;
  customerName: string | null;
  paymentMethod?: string | null;
  shippingMethod?: string | null;
  saleKind?: string;
  shippingChargedGrosze?: number;
  reversedAt?: string | null;
  reverseNumber?: string | null;
  customerRating?: number | null;
  itemCount?: number;
};

export type SaleGift = {
  inventoryItemId: number;
  instanceNumber: string;
  productSku: string;
  productName: string;
};

export type SaleLine = {
  inventoryItemId: number;
  instanceNumber: string;
  productSku: string;
  productName: string;
  salePriceGrosze: number;
};

export type SaleDetail = {
  sale: SaleSummary;
  customer: CustomerView | null;
  gifts?: SaleGift[];
  lines?: SaleLine[];
};

export type SaleInput = {
  inventoryItemId: number;
  saleDate: string;
  channel: string | null;
  salePriceGrosze: number;
  commissionGrosze: number;
  shippingCostGrosze: number;
  packagingCostGrosze: number;
  otherCostsGrosze: number;
  notes: string | null;
  customerId: number | null;
  customer: CustomerDraft | null;
  giftInventoryItemIds?: number[];
  extraItems?: { inventoryItemId: number; salePriceGrosze: number }[];
  paymentMethod?: string | null;
  shippingMethod?: string | null;
  saleKind?: string | null;
  shippingChargedGrosze?: number;
};

/** Zysk zrealizowany: cena − zakup − prowizja − koszty sprzedającego. */
export function computeRealizedResult(input: {
  salePriceGrosze: number;
  purchasePriceGrosze: number;
  commissionGrosze: number;
  shippingCostGrosze: number;
  packagingCostGrosze: number;
  otherCostsGrosze: number;
}): number {
  return (
    input.salePriceGrosze -
    input.purchasePriceGrosze -
    input.commissionGrosze -
    input.shippingCostGrosze -
    input.packagingCostGrosze -
    input.otherCostsGrosze
  );
}
