import { invoke } from "@tauri-apps/api/core";

export const BUILTIN_PRODUCT_TYPES = [
  "SET",
  "FIGURE",
  "BOOK",
  "CATALOG",
  "PART",
  "BOX",
  "GEAR",
  "INSTRUCTION",
] as const;

export type BuiltinProductType = (typeof BUILTIN_PRODUCT_TYPES)[number];

export type CustomProductType = {
  id: number;
  name: string;
  code: string;
  createdAt: string;
  used: number;
};

export type ProductTypeOption = {
  value: string;
  labelKey?:
    | "type.set"
    | "type.figure"
    | "type.book"
    | "type.catalog"
    | "type.part"
    | "type.box"
    | "type.gear"
    | "type.instruction";
  label?: string;
};

export function isBuiltinProductType(value: string): value is BuiltinProductType {
  return (BUILTIN_PRODUCT_TYPES as readonly string[]).includes(value.toUpperCase());
}

export function customProductTypeName(code: string): string | null {
  if (!code.toUpperCase().startsWith("CUSTOM:")) return null;
  const name = code.slice("CUSTOM:".length).trim();
  return name || null;
}

export function productTypeLabelKey(
  type: string,
):
  | "type.set"
  | "type.figure"
  | "type.book"
  | "type.catalog"
  | "type.part"
  | "type.box"
  | "type.gear"
  | "type.instruction"
  | null {
  switch (type.toUpperCase()) {
    case "SET":
      return "type.set";
    case "FIGURE":
      return "type.figure";
    case "BOOK":
      return "type.book";
    case "CATALOG":
      return "type.catalog";
    case "PART":
      return "type.part";
    case "BOX":
      return "type.box";
    case "GEAR":
      return "type.gear";
    case "INSTRUCTION":
      return "type.instruction";
    default:
      return null;
  }
}

export function builtinProductTypeOptions(): ProductTypeOption[] {
  return BUILTIN_PRODUCT_TYPES.map((value) => ({
    value,
    labelKey: productTypeLabelKey(value) ?? undefined,
  }));
}

export async function listCustomProductTypes(): Promise<CustomProductType[]> {
  return invoke<CustomProductType[]>("list_custom_product_types");
}

export async function createCustomProductType(name: string): Promise<CustomProductType> {
  return invoke<CustomProductType>("create_custom_product_type", { name });
}

export async function deleteCustomProductType(id: number): Promise<void> {
  return invoke<void>("delete_custom_product_type", { id });
}
