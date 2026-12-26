import { activeProfile } from "./profilesApi";

export type ReceiptDraft = {
  sku: string;
  name: string;
  productType: string;
  series: string;
  quantity: string;
  unitCost: string;
  pieceCosts: string[];
  shippingCost: string;
  locationId: string;
  purchaseDate: string;
  vendor: string;
  notes: string;
  conditionLabel: string;
  photoPaths: string[];
  catalogImagePath: string | null;
  addMinifigs: boolean;
  extraLines: Array<{
    sku: string;
    name: string;
    productType: string;
    series: string;
    quantity: number;
    unitCosts: number[];
    conditionLabel: string;
    imagePath: string | null;
    photoPaths: string[];
    addMinifigs: boolean;
  }>;
};

async function draftKey(): Promise<string> {
  const profile = await activeProfile();
  return `lego-warehouse-receipt-draft-${profile?.id ?? "none"}`;
}

export async function loadReceiptDraft(): Promise<ReceiptDraft | null> {
  try {
    const raw = localStorage.getItem(await draftKey());
    if (!raw) return null;
    return JSON.parse(raw) as ReceiptDraft;
  } catch {
    return null;
  }
}

export async function saveReceiptDraft(draft: ReceiptDraft): Promise<void> {
  localStorage.setItem(await draftKey(), JSON.stringify(draft));
}

export async function clearReceiptDraft(): Promise<void> {
  localStorage.removeItem(await draftKey());
}
