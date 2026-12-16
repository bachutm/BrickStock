import { invoke } from "@tauri-apps/api/core";

export type SkuLinkTarget =
  | "bricklink"
  | "rebrickable"
  | "brickowl"
  | "both"
  | "all"
  | "ask";

export const SKU_LINK_OPEN_TARGETS = [
  "bricklink",
  "rebrickable",
  "brickowl",
  "both",
  "all",
] as const satisfies ReadonlyArray<Exclude<SkuLinkTarget, "ask">>;

const STORAGE_KEY = "lego-warehouse-sku-link";

export function isSkuLinkTarget(value: string): value is SkuLinkTarget {
  return (
    value === "bricklink" ||
    value === "rebrickable" ||
    value === "brickowl" ||
    value === "both" ||
    value === "all" ||
    value === "ask"
  );
}

export function loadSkuLinkTarget(): SkuLinkTarget {
  const raw = localStorage.getItem(STORAGE_KEY);
  return raw && isSkuLinkTarget(raw) ? raw : "bricklink";
}

export function saveSkuLinkTarget(value: SkuLinkTarget): void {
  localStorage.setItem(STORAGE_KEY, value);
}

export function bricklinkItemId(sku: string): string {
  const trimmed = sku.trim();
  const dash = trimmed.lastIndexOf("-");
  if (dash > 0) {
    const suffix = trimmed.slice(dash + 1);
    if (/^\d+$/.test(suffix)) return trimmed.slice(0, dash);
  }
  return trimmed;
}

export function isRebrickableFigSku(sku: string): boolean {
  return /^fig-/i.test(sku.trim());
}

export function rebrickableSkuFromDescription(description?: string | null): string | null {
  if (!description?.trim()) return null;
  return isRebrickableFigSku(description) ? description.trim() : null;
}

export function bricklinkUrl(sku: string, productType: string): string {
  const id = encodeURIComponent(bricklinkItemId(sku));
  const kind = productType.toUpperCase();
  if (kind === "FIGURE") {
    if (isRebrickableFigSku(sku)) {
      return `https://www.bricklink.com/v2/search.page?q=${encodeURIComponent(sku.trim())}`;
    }
    return `https://www.bricklink.com/v2/catalog/catalogitem.page?M=${id}`;
  }
  if (kind === "PART") {
    return `https://www.bricklink.com/v2/catalog/catalogitem.page?P=${id}`;
  }
  return `https://www.bricklink.com/v2/catalog/catalogitem.page?S=${id}`;
}

export function rebrickableUrl(
  sku: string,
  productType: string,
  rebrickableSku?: string | null,
): string {
  const trimmed = sku.trim();
  const kind = productType.toUpperCase();
  if (kind === "FIGURE") {
    const fig = [rebrickableSku, trimmed].find((value) => value && isRebrickableFigSku(value));
    if (fig) {
      return `https://rebrickable.com/minifigs/${encodeURIComponent(fig.trim())}/`;
    }
    return `https://rebrickable.com/search/?q=${encodeURIComponent(trimmed)}`;
  }
  if (kind === "PART") {
    return `https://rebrickable.com/parts/${encodeURIComponent(trimmed)}/`;
  }
  const setNum = trimmed.includes("-") ? trimmed : `${trimmed}-1`;
  return `https://rebrickable.com/sets/${encodeURIComponent(setNum)}/`;
}

export function brickowlUrl(sku: string): string {
  return `https://www.brickowl.com/search/catalog?query=${encodeURIComponent(sku.trim())}`;
}

export async function openExternalUrl(url: string): Promise<void> {
  try {
    await invoke("open_external_url", { url });
  } catch {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

export function skuCatalogUrls(
  sku: string,
  productType = "SET",
  target: SkuLinkTarget = loadSkuLinkTarget(),
  rebrickableSku?: string | null,
): string[] {
  const urls: string[] = [];
  if (target === "bricklink" || target === "both" || target === "all") {
    urls.push(bricklinkUrl(sku, productType));
  }
  if (target === "rebrickable" || target === "both" || target === "all") {
    urls.push(rebrickableUrl(sku, productType, rebrickableSku));
  }
  if (target === "brickowl" || target === "all") {
    urls.push(brickowlUrl(sku));
  }
  return urls;
}

export async function openSkuInBrowser(
  sku: string,
  productType = "SET",
  target: SkuLinkTarget = loadSkuLinkTarget(),
  rebrickableSku?: string | null,
): Promise<void> {
  for (const url of skuCatalogUrls(sku, productType, target, rebrickableSku)) {
    await openExternalUrl(url);
  }
}
