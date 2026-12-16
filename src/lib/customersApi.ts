import { invoke } from "@tauri-apps/api/core";
import type { CustomerDraft, CustomerView, SaleSummary } from "../types/sale";

export async function listCustomers(): Promise<CustomerView[]> {
  return invoke<CustomerView[]>("list_customers");
}

export async function createCustomer(draft: CustomerDraft): Promise<CustomerView> {
  return invoke<CustomerView>("create_customer", { draft });
}

export async function updateCustomer(id: number, draft: CustomerDraft): Promise<CustomerView> {
  return invoke<CustomerView>("update_customer", { id, draft });
}

export async function deleteCustomer(id: number): Promise<void> {
  return invoke<void>("delete_customer", { id });
}

export async function setCustomerBanned(id: number, banned: boolean): Promise<CustomerView> {
  return invoke<CustomerView>("set_customer_banned", { args: { id, banned } });
}

export async function listCustomerSales(customerId: number): Promise<SaleSummary[]> {
  return invoke<SaleSummary[]>("list_customer_sales", { customerId });
}

export async function setSaleCustomerRating(
  saleId: number,
  rating: number | null,
): Promise<void> {
  return invoke<void>("set_sale_customer_rating", { args: { saleId, rating } });
}
