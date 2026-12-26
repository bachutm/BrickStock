import { listInventory } from "./inventoryApi";
import { listWishlist } from "./productsApi";
import { connectedAccountsStatus } from "./settingsApi";
import {
  bulkWouldExceedCap,
  getApiQuotaStatus,
  setApiQuotaQueue,
  type QuotaStatus,
} from "./apiQuota";

export type BulkFetchKind = "prices" | "photos" | "sku";

export type QuotaCapDecision = "continue" | "queue" | "cancel";

type Asker = (hit: QuotaStatus, kinds: BulkFetchKind[]) => Promise<QuotaCapDecision>;

let asker: Asker | null = null;

export function setQuotaCapAsker(next: Asker | null): void {
  asker = next;
}

async function estimateNeed(
  kinds: BulkFetchKind[],
): Promise<Partial<Record<"bricklink" | "brickowl" | "rebrickable", number>>> {
  const accounts = await connectedAccountsStatus();
  const need: Partial<Record<"bricklink" | "brickowl" | "rebrickable", number>> = {};
  const add = (provider: "bricklink" | "brickowl" | "rebrickable", n: number) => {
    need[provider] = (need[provider] ?? 0) + n;
  };
  if (kinds.includes("prices")) {
    const [stock, wanted] = await Promise.all([
      listInventory({ status: "IN_STOCK" }),
      listWishlist(),
    ]);
    const keys = new Set(
      stock.map(
        (item) =>
          `${item.productSku}\t${item.productType}\t${item.conditionLabel ?? ""}`,
      ),
    );
    const n = keys.size + wanted.length;
    if (accounts.bricklink.connected) add("bricklink", n);
    if (accounts.brickowl.connected) add("brickowl", n);
  }
  if (kinds.includes("photos") || kinds.includes("sku")) {
    const [stock, wanted] = await Promise.all([
      listInventory({ status: "IN_STOCK" }),
      listWishlist(),
    ]);
    const photoSkus = new Set(
      [
        ...stock.filter((item) => !item.productImagePath).map((item) => item.productSku),
        ...wanted.filter((row) => !row.imagePath).map((row) => row.sku),
      ].filter(Boolean),
    );
    const figureSkus = new Set(
      stock
        .filter((item) => item.productType === "FIGURE" && !item.productImagePath)
        .map((item) => item.productSku),
    );
    const n = kinds.includes("sku") ? Math.max(photoSkus.size, figureSkus.size) : photoSkus.size;
    if (n > 0) {
      if (accounts.rebrickable.connected) add("rebrickable", n);
      if (accounts.bricklink.connected) add("bricklink", n);
    }
  }
  return need;
}

export async function guardBulkFetch(kinds: BulkFetchKind[]): Promise<QuotaCapDecision> {
  const unique = [...new Set(kinds)];
  if (unique.length === 0) return "continue";
  try {
    const [rows, need] = await Promise.all([getApiQuotaStatus(), estimateNeed(unique)]);
    const hit = bulkWouldExceedCap(rows, need);
    if (!hit) return "continue";
    const decision = asker ? await asker(hit, unique) : "queue";
    if (decision === "queue") {
      await setApiQuotaQueue(unique);
    }
    return decision;
  } catch {
    return "continue";
  }
}
