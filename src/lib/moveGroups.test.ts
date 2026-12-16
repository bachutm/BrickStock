import { describe, expect, it } from "vitest";
import { groupMoves } from "./moveGroups";

describe("groupMoves", () => {
  it("keeps a single item as its own group", () => {
    const rows = [
      { fromLocationId: 1, toLocationId: 2, createdAt: "2026-01-01 10:00:00", id: 1 },
    ];
    expect(groupMoves(rows)).toEqual([rows]);
  });

  it("groups same warehouse pair in the same second", () => {
    const rows = [
      { fromLocationId: 1, toLocationId: 2, createdAt: "2026-01-01 10:00:00.12", id: 1 },
      { fromLocationId: 1, toLocationId: 2, createdAt: "2026-01-01T10:00:00.99", id: 2 },
      { fromLocationId: 1, toLocationId: 3, createdAt: "2026-01-01 10:00:00", id: 3 },
    ];
    const groups = groupMoves(rows);
    expect(groups).toHaveLength(2);
    expect(groups[0].map((row) => row.id)).toEqual([1, 2]);
    expect(groups[1].map((row) => row.id)).toEqual([3]);
  });
});
