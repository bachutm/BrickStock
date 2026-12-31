import { beforeEach, describe, expect, it, vi } from "vitest";
import { listReceiptDrafts, receiptDraftLabel, receiptDraftStats, saveReceiptDraft } from "./receiptDraft";

vi.mock("./profilesApi", () => ({
  activeProfile: async () => ({ id: "p1" }),
}));

const emptyDraft = {
  sku: "",
  name: "",
  productType: "SET",
  series: "",
  quantity: "1",
  unitCost: "",
  pieceCosts: [""],
  shippingCost: "",
  locationId: "",
  purchaseDate: "2026-12-31",
  vendor: "",
  notes: "",
  conditionLabel: "New",
  photoPaths: [],
  catalogImagePath: null,
  addMinifigs: false,
  extraLines: [],
};

describe("receiptDraft", () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    });
    vi.stubGlobal("crypto", { randomUUID: () => "new-id" });
  });

  it("reads a legacy single draft as one saved receipt", async () => {
    store.set(
      "lego-warehouse-receipt-draft-p1",
      JSON.stringify({ ...emptyDraft, sku: "75301", name: "X-Wing" }),
    );
    const rows = await listReceiptDrafts();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe("legacy");
    expect(rows[0]?.draft.sku).toBe("75301");
  });

  it("keeps more than one saved receipt", async () => {
    await saveReceiptDraft({
      ...emptyDraft,
      gridRows: [{ sku: "75301", name: "X-Wing", productType: "SET", series: "", quantity: "1", unitCost: "10", conditionLabel: "New", imagePath: null }],
    });
    vi.stubGlobal("crypto", { randomUUID: () => "second" });
    await saveReceiptDraft({
      ...emptyDraft,
      gridRows: [{ sku: "75192", name: "Falcon", productType: "SET", series: "", quantity: "1", unitCost: "20", conditionLabel: "New", imagePath: null }],
    });
    const rows = await listReceiptDrafts();
    expect(rows.map((row) => receiptDraftLabel(row.draft))).toEqual(["75192 · Falcon", "75301 · X-Wing"]);
  });

  it("counts filled draft rows and quantity", () => {
    expect(
      receiptDraftStats({
        ...emptyDraft,
        gridRows: [
          { sku: "75301", name: "X-Wing", productType: "SET", series: "", quantity: "2", unitCost: "10", conditionLabel: "New", imagePath: null },
          { sku: "", name: "", productType: "SET", series: "", quantity: "1", unitCost: "", conditionLabel: "New", imagePath: null },
        ],
      }),
    ).toEqual({ itemCount: 1, qty: 2 });
  });
});
