import { useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ItemDetailModal } from "../features/stock/ItemDetailModal";
import { getInventoryItem } from "../lib/inventoryApi";
import type { InventoryItem } from "../types/inventory";

export function InstanceAppLink({
  inventoryItemId,
  children,
}: {
  inventoryItemId: number | null | undefined;
  children: ReactNode;
}) {
  const [item, setItem] = useState<InventoryItem | null>(null);

  function stopRow(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
  }

  if (!inventoryItemId) return <span>{children}</span>;

  return (
    <>
      <button
        type="button"
        className="sku-link"
        onClick={(event) => {
          stopRow(event);
          void getInventoryItem(inventoryItemId).then(setItem);
        }}
        onMouseDown={stopRow}
      >
        {children}
      </button>
      {item
        ? createPortal(<ItemDetailModal item={item} onClose={() => setItem(null)} />, document.body)
        : null}
    </>
  );
}
