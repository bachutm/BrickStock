import { describe, expect, it } from "vitest";
import { matchMoveQuery, suggestMoveItems, type MoveCandidate } from "./moveMatch";

const items: MoveCandidate[] = [
  { id: 1, instanceNumber: "75301.001", productSku: "75301", productName: "X-Wing", locationId: 1, locationName: "A" },
  { id: 2, instanceNumber: "75301.002", productSku: "75301", productName: "X-Wing", locationId: 1, locationName: "A" },
  { id: 3, instanceNumber: "SW0001.001", productSku: "SW0001", productName: "Luke", locationId: 2, locationName: "B" },
];

describe("matchMoveQuery", () => {
  it("matches a unique instance number", () => {
    const match = matchMoveQuery("75301.002", items);
    expect(match.status).toBe("one");
    if (match.status === "one") expect(match.item.id).toBe(2);
  });

  it("asks for the instance when the title hits many copies", () => {
    const byName = matchMoveQuery("X-Wing", items);
    const bySku = matchMoveQuery("75301", items);
    expect(byName.status).toBe("many");
    expect(bySku.status).toBe("many");
    if (byName.status === "many") expect(byName.items.map((item) => item.id)).toEqual([1, 2]);
    if (bySku.status === "many") expect(bySku.items.map((item) => item.id)).toEqual([1, 2]);
  });

  it("matches a unique title", () => {
    const match = matchMoveQuery("luke", items);
    expect(match.status).toBe("one");
    if (match.status === "one") expect(match.item.id).toBe(3);
  });

  it("rejects an unknown query", () => {
    expect(matchMoveQuery("brak", items)).toEqual({ status: "none" });
    expect(matchMoveQuery("  ", items)).toEqual({ status: "empty" });
  });

  it("matches a SKU prefix and ranks suggestions while typing", () => {
    expect(matchMoveQuery("753", items).status).toBe("many");
    expect(suggestMoveItems("sw00", items).items.map((item) => item.id)).toEqual([3]);
    expect(suggestMoveItems("75301.002", items).items[0]?.id).toBe(2);
    expect(suggestMoveItems("", items)).toEqual({ items: [], total: 0 });
  });
});
