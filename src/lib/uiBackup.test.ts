import { describe, expect, it, vi } from "vitest";
import { applyUiSettings, collectUiSettings } from "./uiBackup";

describe("uiBackup", () => {
  it("keeps preference keys and skips drafts", () => {
    const store = new Map<string, string>([
      ["lego-warehouse-locale", "en"],
      ["lego-warehouse-sale-draft-1", "{}"],
    ]);
    vi.stubGlobal("localStorage", {
      get length() {
        return store.size;
      },
      key: (index: number) => [...store.keys()][index] ?? null,
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    });
    const packed = collectUiSettings();
    expect(packed).toContain("lego-warehouse-locale");
    expect(packed).not.toContain("sale-draft");
    store.clear();
    applyUiSettings(packed);
    expect(store.get("lego-warehouse-locale")).toBe("en");
    expect(store.has("lego-warehouse-sale-draft-1")).toBe(false);
  });
});
