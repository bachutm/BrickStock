import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ItemDetailModal } from "../features/stock/ItemDetailModal";
import { getInventoryItem } from "../lib/inventoryApi";
import { itemDetailSlot } from "../lib/modalSlot";
import type { InventoryItem } from "../types/inventory";

export function InstanceAppLink({
  inventoryItemId,
  children,
}: {
  inventoryItemId: number | null | undefined;
  children: ReactNode;
}) {
  const [item, setItem] = useState<InventoryItem | null>(null);
  const closeRef = useRef(() => setItem(null));
  closeRef.current = () => setItem(null);

  function stopRow(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
  }

  useEffect(() => {
    return () => itemDetailSlot.release(closeRef.current);
  }, []);

  if (!inventoryItemId) return <span>{children}</span>;

  return (
    <>
      <button
        type="button"
        className="sku-link"
        onClick={(event) => {
          stopRow(event);
          void getInventoryItem(inventoryItemId).then((next) => {
            itemDetailSlot.take(closeRef.current);
            setItem(next);
          });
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
                itemDetailSlot.release(closeRef.current);
                setItem(null);
              }}
            />,
            document.body,
          )
        : null}
    </>
  );
}
