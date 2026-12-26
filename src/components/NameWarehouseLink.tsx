import { useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ItemDetailModal } from "../features/stock/ItemDetailModal";
import { getInventoryItem } from "../lib/inventoryApi";
import type { InventoryItem } from "../types/inventory";
import { ProductWarehouseModal } from "./ProductWarehouseModal";

export function NameWarehouseLink({
  inventoryItemId,
  sku,
  children,
  className,
}: {
  inventoryItemId?: number | null;
  sku?: string;
  children: ReactNode;
  className?: string;
}) {
  const [item, setItem] = useState<InventoryItem | null>(null);
  const [skuOpen, setSkuOpen] = useState(false);

  function stopRow(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
  }

  async function openPreview() {
    if (sku?.trim()) {
      setSkuOpen(true);
      return;
    }
    if (!inventoryItemId) return;
    setItem(await getInventoryItem(inventoryItemId));
  }

  return (
    <>
      <button
        type="button"
        className={className ?? "sku-link"}
        onClick={(event) => {
          stopRow(event);
          void openPreview();
        }}
        onMouseDown={stopRow}
      >
        {children}
      </button>
      {item
        ? createPortal(<ItemDetailModal item={item} onClose={() => setItem(null)} />, document.body)
        : null}
      {skuOpen && sku ? <ProductWarehouseModal sku={sku} onClose={() => setSkuOpen(false)} /> : null}
    </>
  );
}
