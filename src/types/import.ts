export type ImportResult = {
  rowsRead: number;
  productsCreated: number;
  productsUpdated: number;
  itemsCreated: number;
  wishlistRows: number;
  skippedRows: number;
  purchaseId: number | null;
  createdProductIds: number[];
  importedSets?: ImportSetJob[];
};

export type ImportSetJob = {
  sku: string;
  quantity: number;
  wanted: boolean;
};

export type ImportPreviewRow = {
  sku: string;
  name: string;
  series: string | null;
  rowType: string;
  sealedQty: number;
  builtQty: number;
  qty: number;
  totalPriceGrosze: number;
  unitPriceGrosze: number;
  purchaseDate: string | null;
  store: string | null;
  productExists: boolean;
  action: string;
};

export type ImportPreview = {
  path: string;
  rows: ImportPreviewRow[];
  ownedRows: number;
  wishlistRows: number;
  skippedRows: number;
  itemsToCreate: number;
  totalCostGrosze: number;
  alreadyImported?: boolean;
};

export type UndoImportResult = {
  purchaseId: number | null;
  itemsRemoved: number;
  productsRemoved: number;
};

export type ExportResult = {
  path: string;
  rowsWritten: number;
  ownedRows: number;
  wishlistRows: number;
};

export type CsvImportSummary = {
  purchaseId: number;
  orderNumber: string;
  purchaseDate: string;
  itemsCount: number;
  createdProductsCount: number;
};

export function formatImportResult(
  result: ImportResult,
  t?: (
    key: "import.result",
    vars: Record<string, string | number>,
  ) => string,
): string {
  if (t) {
    return t("import.result", {
      rows: result.rowsRead,
      created: result.productsCreated,
      updated: result.productsUpdated,
      items: result.itemsCreated,
      wishlist: result.wishlistRows,
      skipped: result.skippedRows,
    });
  }
  return [
    `Wiersze: ${result.rowsRead}`,
    `produkty +${result.productsCreated}/↻${result.productsUpdated}`,
    `egzemplarze +${result.itemsCreated}`,
    `wishlist: ${result.wishlistRows}`,
    `pominięte: ${result.skippedRows}`,
  ].join(" · ");
}

export function actionLabelKey(
  action: string,
):
  | "import.action.stock"
  | "import.action.catalog"
  | "import.action.wanted"
  | "import.action.skip" {
  switch (action) {
    case "magazyn":
      return "import.action.stock";
    case "katalog":
      return "import.action.catalog";
    case "wishlist":
      return "import.action.wanted";
    default:
      return "import.action.skip";
  }
}

/** @deprecated Prefer actionLabelKey + t() */
export function actionLabel(action: string): string {
  switch (action) {
    case "magazyn":
      return "Do magazynu";
    case "katalog":
      return "Tylko katalog";
    case "wishlist":
      return "Lista życzeń";
    default:
      return "Pominięte";
  }
}
