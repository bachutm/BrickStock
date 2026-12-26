import { convertFileSrc } from "@tauri-apps/api/core";

const cache = new Map<string, string>();

export function catalogSrc(sku: string | null | undefined): string | null {
  const key = sku?.trim() ?? "";
  if (!key) return null;
  const hit = cache.get(key);
  if (hit) return hit;
  try {
    const src = convertFileSrc(key, "catalog");
    cache.set(key, src);
    return src;
  } catch {
    return null;
  }
}
