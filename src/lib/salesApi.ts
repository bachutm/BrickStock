import { invoke } from "@tauri-apps/api/core";
import type { SaleDetail, SaleInput, SaleSummary } from "../types/sale";

export async function listSales(limit = 100): Promise<SaleSummary[]> {
  return invoke<SaleSummary[]>("list_sales", { limit });
}

export async function getSale(id: number): Promise<SaleDetail> {
  return invoke<SaleDetail>("get_sale", { id });
}

export async function createSale(input: SaleInput): Promise<SaleDetail> {
  return invoke<SaleDetail>("create_sale", { input });
}

export async function updateSale(id: number, input: SaleInput): Promise<SaleDetail> {
  return invoke<SaleDetail>("update_sale", { id, input });
}

export async function undoSale(id: number): Promise<void> {
  return invoke<void>("undo_sale", { id });
}

export async function fetchRealizedProfitTotal(): Promise<number> {
  return invoke<number>("realized_profit_total");
}
