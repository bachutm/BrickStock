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
  fetchPhotos?: boolean;
  gridRows?: Array<{
    sku: string;
    name: string;
    productType: string;
    series: string;
    releaseYear?: string;
    pieceCount?: string;
    quantity: string;
    unitCost: string;
    pieceCosts?: string[];
    conditionLabel: string;
    imagePath: string | null;
    photoPaths?: string[];
    addMinifigs?: boolean;
    marketValue?: string;
  }>;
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

export type SavedReceiptDraft = {
  id: string;
  savedAt: string;
  draft: ReceiptDraft;
};

async function draftKey(): Promise<string> {
  const profile = await activeProfile();
  return `lego-warehouse-receipt-draft-${profile?.id ?? "none"}`;
}

function isDraft(value: unknown): value is ReceiptDraft {
  return Boolean(value && typeof value === "object" && ("gridRows" in value || "sku" in value));
}

function parseList(raw: string | null): SavedReceiptDraft[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (row): row is SavedReceiptDraft =>
          Boolean(row && typeof row === "object" && "id" in row && "draft" in row && isDraft(row.draft)),
      );
    }
    if (isDraft(parsed)) {
      return [{ id: "legacy", savedAt: new Date().toISOString(), draft: parsed }];
    }
  } catch {
    return [];
  }
  return [];
}

async function writeList(rows: SavedReceiptDraft[]): Promise<void> {
  const key = await draftKey();
  if (rows.length === 0) localStorage.removeItem(key);
  else localStorage.setItem(key, JSON.stringify(rows));
}

export async function listReceiptDrafts(): Promise<SavedReceiptDraft[]> {
  return parseList(localStorage.getItem(await draftKey()));
}

export async function loadReceiptDraft(): Promise<ReceiptDraft | null> {
  const rows = await listReceiptDrafts();
  return rows[0]?.draft ?? null;
}

export async function saveReceiptDraft(draft: ReceiptDraft, id?: string | null): Promise<string> {
  const rows = await listReceiptDrafts();
  const nextId = id && rows.some((row) => row.id === id) ? id : crypto.randomUUID();
  const next: SavedReceiptDraft = {
    id: nextId,
    savedAt: new Date().toISOString(),
    draft,
  };
  await writeList([next, ...rows.filter((row) => row.id !== nextId)]);
  return nextId;
}

export async function deleteReceiptDraft(id: string): Promise<void> {
  const rows = await listReceiptDrafts();
  await writeList(rows.filter((row) => row.id !== id));
}

export async function clearReceiptDraft(): Promise<void> {
  localStorage.removeItem(await draftKey());
}

export function receiptDraftStats(draft: ReceiptDraft): { itemCount: number; qty: number } {
  const rows = (draft.gridRows ?? []).filter(
    (row) => row.sku.trim() || row.name.trim() || row.unitCost.trim(),
  );
  if (rows.length === 0 && draft.sku.trim()) {
    return { itemCount: 1, qty: Number(draft.quantity) || 1 };
  }
  return {
    itemCount: rows.length,
    qty: rows.reduce((sum, row) => sum + (Number(row.quantity) || 0), 0),
  };
}

export function receiptDraftLabel(draft: ReceiptDraft): string {
  const rows = draft.gridRows ?? [];
  const names = rows
    .map((row) => [row.sku.trim(), row.name.trim()].filter(Boolean).join(" · "))
    .filter(Boolean);
  if (names.length === 0 && draft.sku.trim()) {
    return [draft.sku.trim(), draft.name.trim()].filter(Boolean).join(" · ");
  }
  if (names.length === 0) return "";
  if (names.length === 1) return names[0] ?? "";
  return `${names[0]} +${names.length - 1}`;
}
