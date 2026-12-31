import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ItemDetailModal } from "../features/stock/ItemDetailModal";
import { getInventoryItem } from "../lib/inventoryApi";
import { itemDetailSlot } from "../lib/modalSlot";
import { openWarehousePreview } from "../lib/warehousePreview";
import type { InventoryItem } from "../types/inventory";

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
  const closeItem = useRef(() => setItem(null));
  closeItem.current = () => setItem(null);

  useEffect(() => {
    return () => itemDetailSlot.release(closeItem.current);
  }, []);

  function stopRow(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
  }

  async function openPreview() {
    if (sku?.trim()) {
      openWarehousePreview(sku);
      return;
    }
    if (!inventoryItemId) return;
    const next = await getInventoryItem(inventoryItemId);
    itemDetailSlot.take(closeItem.current);
    setItem(next);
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
        ? createPortal(
            <ItemDetailModal
              item={item}
              onClose={() => {
                itemDetailSlot.release(closeItem.current);
                setItem(null);
              }}
            />,
            document.body,
          )
        : null}
    </>
  );
}
