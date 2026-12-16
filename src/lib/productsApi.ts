import { invoke } from "@tauri-apps/api/core";
import { notifyDataChanged } from "./dataEvents";
import type { Product, ProductInput, ProductListArgs } from "../types/product";

export async function countProducts(): Promise<number> {
  return invoke<number>("count_products");
}

export async function listProducts(args: ProductListArgs = {}): Promise<Product[]> {
  return invoke<Product[]>("list_products", {
    args: {
      query: args.query || null,
      productType: args.productType || null,
      sortBy: args.sortBy ?? "sku",
      sortDir: args.sortDir ?? "asc",
    },
  });
}

export async function listWishlist(): Promise<Product[]> {
  return invoke<Product[]>("list_wishlist");
}

export async function createProduct(input: ProductInput): Promise<Product> {
  const row = await invoke<Product>("create_product", { input });
  notifyDataChanged();
  return row;
}

export async function updateProduct(id: number, input: ProductInput): Promise<Product> {
  const row = await invoke<Product>("update_product", { id, input });
  notifyDataChanged();
  return row;
}

export async function deleteProduct(id: number): Promise<void> {
  await invoke<void>("delete_product", { id });
  notifyDataChanged();
}

export async function markWanted(
  id: number,
  wanted: boolean,
  wantedPriceGrosze?: number | null,
): Promise<Product> {
  const row = await invoke<Product>("mark_wanted", {
    id,
    wanted,
    wantedPriceGrosze: wantedPriceGrosze ?? null,
  });
  notifyDataChanged();
  return row;
}
