import { invoke } from "@tauri-apps/api/core";
import type {
  DashboardStats,
  FinancialReport,
  StockMovementRow,
  WarehouseReportRow,
} from "../types/reports";

export async function fetchDashboardStats(): Promise<DashboardStats> {
  return invoke<DashboardStats>("dashboard_stats");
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
