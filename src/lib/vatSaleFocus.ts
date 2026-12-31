export type VatSaleBucket = "before" | "after";

export type VatSaleFocus = {
  bucket: VatSaleBucket;
  ids: number[];
};

const EVENT = "lego-vat-sale-focus";

let pending: VatSaleFocus | null = null;

export function openVatSaleInstances(focus: VatSaleFocus): void {
  pending = focus;
  window.dispatchEvent(new Event(EVENT));
}

export function takeVatSaleFocus(): VatSaleFocus | null {
  const next = pending;
  pending = null;
  return next;
}

export function subscribeVatSaleFocus(onFocus: () => void): () => void {
  window.addEventListener(EVENT, onFocus);
  return () => window.removeEventListener(EVENT, onFocus);
}
