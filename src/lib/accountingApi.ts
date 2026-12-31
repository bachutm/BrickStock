import { invoke } from "@tauri-apps/api/core";

export type AccountingConfig = {
  originPl: boolean;
  accountingEnabled: boolean;
  taxYear: number;
  costMethod: "incurred" | "on_sale" | string;
  baseCurrency: string;
  platforms: string[];
  alertThresholds: number[];
};

export type AccountingConfigPatch = {
  originPl?: boolean;
  accountingEnabled?: boolean;
  taxYear?: number;
  costMethod?: string;
  baseCurrency?: string;
  platforms?: string[];
  alertThresholds?: number[];
};

export type ActivityLimit = {
  id: number;
  year: number;
  minWageGrosze: number;
  multiplierPct: number;
  quarterlyLimitGrosze: number;
  notes: string | null;
};

export type AccountingDashboard = {
  fromDate: string;
  toDate: string;
  dueRevenueGrosze: number;
  dueRevenueQuarterGrosze: number;
  taxRevenueGrosze: number;
  cashReceivedGrosze: number;
  taxCostsGrosze: number;
  operatingCostsGrosze: number;
  taxIncomeGrosze: number;
  warehouseValueGrosze: number;
  warehouseProfitGrosze: number;
  orderCount: number;
  setsSold: number;
  yearDueGrosze: number;
  yearTaxCostsGrosze: number;
  limit: ActivityLimit;
  usagePct: number;
  remainingGrosze: number;
  alertLevel: number | null;
  ceidgRequired: boolean;
  quarter: number;
  limitYear: number;
};

export type AccountingSaleRow = {
  id: number;
  saleId: number | null;
  saleDate: string;
  paymentDate: string | null;
  platform: string;
  orderNumber: string | null;
  buyer: string | null;
  sku: string;
  setName: string;
  qty: number;
  unitPriceGrosze: number;
  lineTotalGrosze: number;
  shippingChargedGrosze: number;
  paymentStatus: string;
  orderStatus: string;
  fulfilledDate: string | null;
  cashReceivedGrosze: number;
  discountGrosze: number;
  cancelled: boolean;
  dueRevenueGrosze: number;
  taxRevenueGrosze: number;
  saleKind: string;
  refundGrosze: number;
  buyerShippingGrosze: number;
  lines: AccountingDocLine[];
};

export type TaxPrivateRow = {
  saleId: number | null;
  saleDate: string;
  purchaseDate: string | null;
  saleGrosze: number;
  costGrosze: number;
  taxable: boolean;
};

export type TaxReport = {
  year: number;
  quarter: number;
  dnDueQuarterGrosze: number;
  dnLimitGrosze: number;
  dnReceivedGrosze: number;
  dnCostsGrosze: number;
  dnIncomeGrosze: number;
  otherIncomeGrosze: number;
  privateRows: TaxPrivateRow[];
  vatStatus: string;
  vatSalesGrosze: number;
  vatLimitGrosze: number;
  pitThresholdGrosze: number;
  pitScaleNote: string;
};

export type AccountingDocLine = {
  sku: string;
  name: string;
  qty: number;
};

export type AccountingPurchaseRow = {
  id: number;
  purchaseId: number | null;
  purchaseDate: string;
  vendor: string | null;
  sku: string | null;
  setName: string | null;
  ean: string | null;
  qty: number;
  unitCostGrosze: number;
  lineTotalGrosze: number;
  documentNumber: string | null;
  documentType: string;
  paymentDate: string | null;
  taxDeductible: boolean;
  stockStatus: string | null;
  notes: string | null;
  lines: AccountingDocLine[];
};

export type AccountingCostRow = {
  id: number;
  incurredDate: string;
  category: string;
  amountGrosze: number;
  currency: string;
  fxRateBps: number | null;
  amountPlnGrosze: number;
  vendor: string | null;
  documentNumber: string | null;
  description: string | null;
  saleId: number | null;
  settlementStatus: string;
  taxDeductible: boolean;
  paidDate: string | null;
};

export type AccountingCostInput = {
  incurredDate: string;
  category: string;
  amountGrosze: number;
  currency?: string;
  fxRateBps?: number | null;
  vendor?: string | null;
  documentNumber?: string | null;
  description?: string | null;
  saleId?: number | null;
  settlementStatus?: string;
  taxDeductible?: boolean;
  paidDate?: string | null;
};

export type ProfitabilityRow = {
  sku: string;
  name: string;
  purchaseGrosze: number;
  saleGrosze: number;
  blCommissionGrosze: number;
  paymentFeeGrosze: number;
  packagingGrosze: number;
  shippingGrosze: number;
  otherGrosze: number;
  grossProfitGrosze: number;
  operatingProfitGrosze: number;
  marginBps: number | null;
  minPriceGrosze: number;
};

export type Pit36Report = {
  year: number;
  taxRevenueGrosze: number;
  taxCostsGrosze: number;
  taxIncomeGrosze: number;
  costsByCategory: Array<{ category: string; amountGrosze: number }>;
  sales: AccountingSaleRow[];
  purchases: AccountingPurchaseRow[];
  disclaimer: string;
};

export type AccountingDocRow = {
  id: number;
  docDate: string;
  docType: string;
  amountGrosze: number | null;
  filePath: string;
  originalName: string | null;
  saleId: number | null;
  purchaseId: number | null;
  costId: number | null;
  inventoryItemId: number | null;
};

export const COST_CATEGORIES = [
  "lego_sets",
  "packaging",
  "cartons",
  "protective",
  "bl_commission",
  "payment_fee",
  "shipping",
  "courier_label",
  "other",
] as const;

export async function getAccountingConfig(): Promise<AccountingConfig> {
  return invoke("accounting_config");
}

export async function setAccountingConfig(
  patch: AccountingConfigPatch,
): Promise<AccountingConfig> {
  return invoke("set_accounting_config", { patch });
}

export async function fetchAccountingDashboard(
  fromDate: string,
  toDate: string,
): Promise<AccountingDashboard> {
  return invoke("accounting_dashboard", { fromDate, toDate });
}

export async function listAccountingSales(args: {
  fromDate?: string;
  toDate?: string;
  query?: string;
  limit?: number;
  offset?: number;
}): Promise<AccountingSaleRow[]> {
  return invoke("list_accounting_sales", args);
}

export async function updateAccountingSale(
  id: number,
  patch: Partial<AccountingSaleRow> & {
    shippingChargedGrosze?: number;
    cashReceivedGrosze?: number;
    discountGrosze?: number;
    cancelled?: boolean;
  },
): Promise<AccountingSaleRow> {
  return invoke("update_accounting_sale", { id, patch });
}

export async function listAccountingPurchases(args: {
  fromDate?: string;
  toDate?: string;
  query?: string;
  limit?: number;
}): Promise<AccountingPurchaseRow[]> {
  return invoke("list_accounting_purchases", args);
}

export async function deleteAccountingPurchase(id: number): Promise<void> {
  return invoke("delete_accounting_purchase", { id });
}

export async function deleteAccountingPurchases(ids: number[]): Promise<number> {
  return invoke("delete_accounting_purchases", { ids });
}

export async function deleteAccountingPurchasesFiltered(args: {
  fromDate?: string;
  toDate?: string;
  query?: string;
}): Promise<number> {
  return invoke("delete_accounting_purchases_filtered", args);
}

export async function updateAccountingPurchase(
  id: number,
  patch: {
    ean?: string;
    documentNumber?: string;
    documentType?: string;
    paymentDate?: string;
    taxDeductible?: boolean;
    notes?: string;
  },
): Promise<AccountingPurchaseRow> {
  return invoke("update_accounting_purchase", { id, patch });
}

export async function listAccountingCosts(args: {
  fromDate?: string;
  toDate?: string;
  limit?: number;
}): Promise<AccountingCostRow[]> {
  return invoke("list_accounting_costs", args);
}

export async function createAccountingCost(
  input: AccountingCostInput,
): Promise<AccountingCostRow> {
  return invoke("create_accounting_cost", { input });
}

export async function deleteAccountingCost(id: number): Promise<void> {
  return invoke("delete_accounting_cost", { id });
}

export type ProfitabilityOpts = {
  platform?: string | null;
  priceSource?: string | null;
  condition?: string | null;
  purchaseGrosze?: number | null;
  commissionGrosze?: number | null;
  shippingGrosze?: number | null;
  packagingGrosze?: number | null;
  otherGrosze?: number | null;
};

export type PlatformChannelSummary = {
  channel: string;
  salesCount: number;
  revenueGrosze: number;
  commissionGrosze: number;
  shippingGrosze: number;
  packagingGrosze: number;
  otherGrosze: number;
  resultGrosze: number;
};

export async function fetchProfitability(
  query?: string,
  includeWanted = false,
  wantedOnly = false,
  locationId?: number | null,
  opts?: ProfitabilityOpts,
): Promise<ProfitabilityRow[]> {
  return invoke("accounting_profitability", {
    query: query || null,
    includeWanted,
    wantedOnly,
    locationId: locationId ?? null,
    opts: opts ?? null,
  });
}

export async function fetchPlatformChannelSummary(): Promise<PlatformChannelSummary[]> {
  return invoke("platform_channel_summary");
}

export async function simulateAccountingPrice(
  sku: string,
  salePriceGrosze: number,
  opts?: ProfitabilityOpts,
): Promise<ProfitabilityRow> {
  return invoke("simulate_accounting_price", { input: { sku, salePriceGrosze, opts: opts ?? {} } });
}

export async function fetchPit36(year: number): Promise<Pit36Report> {
  return invoke("pit36_report", { year });
}

export async function exportPit36(
  year: number,
  path: string,
  format: "csv" | "xlsx",
): Promise<string> {
  return invoke("export_pit36", { year, path, format });
}

export async function fetchTaxReport(year: number): Promise<TaxReport> {
  return invoke("tax_report", { year });
}

export async function addOtherIncome(input: {
  incomeDate: string;
  amountGrosze: number;
  description?: string | null;
}): Promise<number> {
  return invoke("add_other_income", input);
}

export async function setVatStatus(status: string): Promise<string> {
  return invoke("set_vat_status", { status });
}

export async function listActivityLimits(): Promise<ActivityLimit[]> {
  return invoke("list_activity_limits");
}

export async function upsertActivityLimit(input: {
  year: number;
  minWageGrosze: number;
  multiplierPct: number;
  notes?: string | null;
}): Promise<ActivityLimit> {
  return invoke("upsert_activity_limit", { input });
}

export async function listAccountingDocs(): Promise<AccountingDocRow[]> {
  return invoke("list_accounting_docs", { limit: 200 });
}

export type PurchaseDocMarks = {
  purchaseIds: number[];
  inventoryItemIds: number[];
};

export async function listPurchaseDocMarks(): Promise<PurchaseDocMarks> {
  return invoke("list_purchase_doc_marks");
}

export function itemHasPurchaseDoc(
  item: { id: number; purchaseId?: number | null },
  marks: PurchaseDocMarks | null,
): boolean {
  if (!marks) return false;
  if (marks.inventoryItemIds.includes(item.id)) return true;
  return item.purchaseId != null && marks.purchaseIds.includes(item.purchaseId);
}

export async function addAccountingDoc(input: {
  docDate: string;
  docType: string;
  amountGrosze?: number | null;
  sourcePath: string;
  saleId?: number | null;
  purchaseId?: number | null;
  costId?: number | null;
  inventoryItemId?: number | null;
}): Promise<AccountingDocRow> {
  return invoke("add_accounting_doc", { input });
}

export async function deleteAccountingDoc(id: number): Promise<void> {
  return invoke("delete_accounting_doc", { id });
}

export type AccountingDocPreview = {
  fileName: string;
  mimeType: string;
  dataBase64: string;
};

export async function readAccountingDoc(id: number): Promise<AccountingDocPreview> {
  return invoke("read_accounting_doc", { id });
}

export async function readPreviewPath(path: string): Promise<AccountingDocPreview> {
  return invoke("read_preview_path", { path });
}

export async function setBackupsDir(path: string | null): Promise<string> {
  return invoke("set_backups_dir", { path });
}
