export type MoveGroupKey = {
  fromLocationId?: number | null;
  toLocationId?: number | null;
  createdAt: string;
};

export function moveStamp(createdAt: string): string {
  return createdAt.replace("T", " ").slice(0, 19);
}

export function groupMoves<T extends MoveGroupKey>(rows: T[]): T[][] {
  const map = new Map<string, T[]>();
  const order: string[] = [];
  for (const row of rows) {
    const key = `${row.fromLocationId ?? ""}|${row.toLocationId ?? ""}|${moveStamp(row.createdAt)}`;
    let group = map.get(key);
    if (!group) {
      group = [];
      map.set(key, group);
      order.push(key);
    }
    group.push(row);
  }
  return order.map((key) => map.get(key) ?? []);
}
