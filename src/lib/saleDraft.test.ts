import { beforeEach, describe, expect, it, vi } from "vitest";
import { listSaleDrafts, saveSaleDraft } from "./saleDraft";

vi.mock("./profilesApi", () => ({
  activeProfile: async () => ({ id: "p1" }),
}));

describe("saleDraft", () => {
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

  it("reads a legacy single draft as one planned sale", async () => {
    store.set(
      "lego-warehouse-sale-draft-p1",
      JSON.stringify({ draft: { customerName: "Ala" }, saleStep: 1 }),
    );
    const rows = await listSaleDrafts<{ customerName: string }>();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe("legacy");
    expect(rows[0]?.draft.customerName).toBe("Ala");
  });

  it("keeps more than one planned sale", async () => {
    await saveSaleDraft({ customerName: "Ala" }, 0, null);
    vi.stubGlobal("crypto", { randomUUID: () => "second" });
    await saveSaleDraft({ customerName: "Ola" }, 1, null);
    const rows = await listSaleDrafts<{ customerName: string }>();
    expect(rows.map((row) => row.draft.customerName)).toEqual(["Ola", "Ala"]);
  });
});
