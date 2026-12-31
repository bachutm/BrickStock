import { itemDetailSlot } from "./modalSlot";

type Listener = () => void;

let current: string | null = null;
const listeners = new Set<Listener>();

function emit() {
  listeners.forEach((fn) => fn());
}

export function warehousePreviewSku() {
  return current;
}

export function subscribeWarehousePreview(fn: Listener) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function openWarehousePreview(sku: string) {
  const next = sku.trim();
  if (!next) return;
  if (current && current.toLowerCase() !== next.toLowerCase()) itemDetailSlot.close();
  current = next;
  emit();
}

export function closeWarehousePreview() {
  current = null;
  emit();
}
