export type WishlistDealFocus = {
  dealOnly: boolean;
};

const EVENT = "lego-wishlist-deal-focus";

let pending: WishlistDealFocus | null = null;

export function openWishlistDeals(focus: WishlistDealFocus): void {
  pending = focus;
  window.dispatchEvent(new Event(EVENT));
}

export function takeWishlistDealFocus(): WishlistDealFocus | null {
  const next = pending;
  pending = null;
  return next;
}

export function subscribeWishlistDealFocus(onFocus: () => void): () => void {
  window.addEventListener(EVENT, onFocus);
  return () => window.removeEventListener(EVENT, onFocus);
}
