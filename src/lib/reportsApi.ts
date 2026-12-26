import { invoke } from "@tauri-apps/api/core";
import type {
  DashboardStats,
  FinancialReport,
  StockMovementRow,
  WarehouseReportRow,
} from "../types/reports";

export async function fetchDashboardStats(
  locationId?: number | null,
): Promise<DashboardStats> {
  return invoke<DashboardStats>("dashboard_stats", {
    locationId: locationId ?? null,
  });
}

export type ReportPriceSource = "stored" | "bricklink" | "brickowl";

export async function fetchFinancialReport(
  locationId?: number | null,
  priceSource: ReportPriceSource = "stored",
): Promise<FinancialReport> {
  return invoke<FinancialReport>("financial_report", {
    locationId: locationId ?? null,
    priceSource,
  });
}

export type FinanceMonth = {
  month: string;
  purchaseGrosze: number;
  revenueGrosze: number;
  resultGrosze: number;
  orderCount: number;
  itemCount: number;
  customerCount: number;
};

export type CustomerChart = {
  name: string;
  country?: string | null;
  orderCount: number;
  revenueGrosze: number;
};

export type FinanceRange = "3m" | "6m" | "12m" | "24m" | "year" | "prev" | "all";

export async function fetchFinanceSeries(range: FinanceRange = "12m"): Promise<FinanceMonth[]> {
  return invoke<FinanceMonth[]>("finance_series", { range });
}

export async function fetchCustomerChart(): Promise<CustomerChart[]> {
  return invoke<CustomerChart[]>("customer_chart");
}

export async function fetchWarehouseReports(
  priceSource: ReportPriceSource = "stored",
): Promise<WarehouseReportRow[]> {
  return invoke<WarehouseReportRow[]>("warehouse_reports", { priceSource });
}

export async function listStockMovements(
  limit = 200,
  inventoryItemId?: number | null,
): Promise<StockMovementRow[]> {
  return invoke<StockMovementRow[]>("list_stock_movements", {
    limit,
    inventoryItemId: inventoryItemId ?? null,
  });
}

export async function deleteStockMovement(id: number): Promise<void> {
  return invoke<void>("delete_stock_movement", { id });
}

export async function updateMarketValue(input: {
  inventoryItemId: number;
  marketValueGrosze: number;
  note?: string | null;
}): Promise<void> {
  return invoke<void>("update_market_value", {
    input: {
      inventoryItemId: input.inventoryItemId,
      marketValueGrosze: input.marketValueGrosze,
      note: input.note ?? null,
    },
  });
}
