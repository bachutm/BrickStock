const KEY = "lego-warehouse-stock-columns-v3";
const EVENT = "lego-warehouse-stock-columns";

export const STOCK_COLUMNS = [
  "photos",
  "sku",
  "name",
  "number",
  "series",
  "type",
  "condition",
  "warehouse",
  "status",
  "purchase",
  "valuation",
] as const;

export type StockColumn = (typeof STOCK_COLUMNS)[number];

export type StockColumnState = Record<StockColumn, boolean>;

export const STOCK_COLUMN_DEFAULTS: StockColumnState = {
  photos: true,
  number: true,
  sku: true,
  name: true,
  series: true,
  type: true,
  condition: true,
  warehouse: true,
  status: true,
  purchase: true,
  valuation: true,
};

export type StockColumnPrefs = {
  visible: StockColumnState;
  order: StockColumn[];
};

export function isStockColumn(value: string): value is StockColumn {
  return (STOCK_COLUMNS as readonly string[]).includes(value);
}

function normalizeOrder(raw: unknown): StockColumn[] {
  const order: StockColumn[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === "string" && isStockColumn(item) && !order.includes(item)) {
        order.push(item);
      }
    }
  }
  if (!order.includes("sku")) {
    const afterPhotos = order.indexOf("photos");
    order.splice(afterPhotos >= 0 ? afterPhotos + 1 : 0, 0, "sku");
  }
  if (!order.includes("series")) {
    const afterNumber = order.indexOf("number");
    const afterName = order.indexOf("name");
    const at =
      afterNumber >= 0
        ? afterNumber + 1
        : afterName >= 0
          ? afterName + 1
          : order.length;
    order.splice(at, 0, "series");
  }
  for (const col of STOCK_COLUMNS) {
    if (!order.includes(col)) order.push(col);
  }
  return order;
}

/** Lista w pickerze: wyżej = bliżej lewej w tabeli. */
export function stockColumnsForPicker(order: StockColumn[]): StockColumn[] {
  return normalizeOrder(order);
}

export function stockColumnsFromPicker(picker: StockColumn[]): StockColumn[] {
  return normalizeOrder(picker);
}

export function loadStockColumns(): StockColumnPrefs {
  const visible = { ...STOCK_COLUMN_DEFAULTS };
  let order = [...STOCK_COLUMNS];
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as unknown;
    if (!raw || typeof raw !== "object") {
      return { visible, order };
    }
    const record = raw as Record<string, unknown>;
    for (const key of STOCK_COLUMNS) {
      const value = record[key];
      if (typeof value === "boolean") visible[key] = value;
    }
    order = normalizeOrder(record.order);
  } catch {
    return { visible, order };
  }
  if (!STOCK_COLUMNS.some((key) => visible[key])) visible.number = true;
  return { visible, order };
}

export function saveStockColumns(value: StockColumnPrefs): void {
  const visible = { ...value.visible };
  if (!STOCK_COLUMNS.some((key) => visible[key])) visible.number = true;
  const order = normalizeOrder(value.order);
  localStorage.setItem(KEY, JSON.stringify({ ...visible, order }));
  window.dispatchEvent(new Event(EVENT));
}

export function visibleStockColumnCount(value: StockColumnState): number {
  return STOCK_COLUMNS.filter((key) => value[key]).length;
}

export function orderedVisibleStockColumns(prefs: StockColumnPrefs): StockColumn[] {
  return normalizeOrder(prefs.order).filter((id) => prefs.visible[id]);
}

export function moveStockColumn(
  order: StockColumn[],
  id: StockColumn,
  dir: -1 | 1,
): StockColumn[] {
  const next = normalizeOrder(order);
  const index = next.indexOf(id);
  const swap = index + dir;
  if (index < 0 || swap < 0 || swap >= next.length) return next;
  [next[index], next[swap]] = [next[swap], next[index]];
  return next;
}

export function reorderStockColumn(
  order: StockColumn[],
  fromId: StockColumn,
  toId: StockColumn,
): StockColumn[] {
  const next = [...order];
  const from = next.indexOf(fromId);
  if (from < 0 || fromId === toId) return normalizeOrder(next);
  next.splice(from, 1);
  const to = next.indexOf(toId);
  if (to < 0) return normalizeOrder([...next, fromId]);
  next.splice(to, 0, fromId);
  return normalizeOrder(next);
}
