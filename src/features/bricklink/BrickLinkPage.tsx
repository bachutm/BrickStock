import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CatalogThumb } from "../../components/CatalogThumb";
import { useConfirm } from "../../components/ConfirmDialog";
import { FilterToolbar } from "../../components/FilterToolbar";
import { PinnedSelect } from "../../components/PinnedSelect";
import { InstanceAppLink } from "../../components/InstanceAppLink";
import { SkuLink } from "../../components/SkuLink";
import { StatusOk } from "../../components/StatusOk";
import { StockPhotoThumb } from "../../components/StockPhotoThumb";
import { useI18n } from "../../i18n";
import { errorMessage } from "../../lib/api";
import {
  createBricklinkStoreItem,
  deleteBricklinkStoreItem,
  getBricklinkOrder,
  getBricklinkOrderItems,
  getBricklinkOrderMessages,
  fetchBricklinkMemberRatings,
  listBricklinkFeedback,
  listBricklinkSavedFeedback,
  listBricklinkSavedOrders,
  listBricklinkSavedRatings,
  listBricklinkSavedStore,
  listBricklinkImported,
  listBricklinkOrders,
  listBricklinkStore,
  markBricklinkImported,
  postBricklinkFeedback,
  replyBricklinkFeedback,
  updateBricklinkStoreItem,
  type BricklinkFeedback,
  type BricklinkMemberRatings,
  type BricklinkOrder,
  type BricklinkOrderItem,
  type BricklinkOrderMessage,
} from "../../lib/bricklinkApi";
import {
  compareStore,
  filterStoreRows,
  orderDate,
  pickStockCopies,
  placedOrdersToImport,
  storeBrickFill,
  storeBuyGrosze,
  storeMargin,
  type StoreCompareRow,
} from "../../lib/bricklinkMatch";
import { marginTone, marginToneColor } from "../../lib/marginTone";
import { builtinProductTypeOptions, productTypeLabelKey } from "../../lib/productTypes";
import { customProductTypeName } from "../../types/product";
import { notifyDataChanged } from "../../lib/dataEvents";
import { formatDate, formatDateTime, priceAge } from "../../lib/date";
import { bricklinkOrderUrl, bricklinkStoreUrl } from "../../lib/profileLinks";
import { openExternalUrl } from "../../lib/skuLinks";
import { listInventory, updateInventoryItem } from "../../lib/inventoryApi";
import { lookupCatalogSku } from "../../lib/settingsApi";
import { listLocations } from "../../lib/locationsApi";
import { createReceipt } from "../../lib/receiptsApi";
import { createSale } from "../../lib/salesApi";
import { locationLabel } from "../../lib/locationLabel";
import { useMoney } from "../../lib/CurrencyProvider";
import type { InventoryItem } from "../../types/inventory";
import type { Location } from "../../types/location";

type Tab = "in" | "out" | "store" | "feedback";

const BRICK_FILL: Record<string, string> = {
  yellow: "#F2CD37",
  blue: "#0055BF",
  green: "#237841",
  red: "#C91A09",
  purple: "#81007B",
  darkTurquoise: "#008F9B",
  orange: "#FE8A18",
  darkPink: "#C870A0",
  tan: "#E4CD9E",
  violet: "#4354A3",
  store: "#F2CD37",
};

function BrickIcon({ color, fill = 1 }: { color: string; fill?: number }) {
  const clipId = useId();
  const width = Math.max(0, Math.min(1, fill)) * 16;
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <defs>
        <clipPath id={clipId}>
          <rect x="0" y="0" width={width} height="16" />
        </clipPath>
      </defs>
      <rect x="2" y="6" width="12" height="8" rx="1" fill="var(--input-bg)" stroke="var(--border)" />
      <circle cx="8" cy="5" r="2.2" fill="var(--input-bg)" stroke="var(--border)" />
      <g clipPath={`url(#${clipId})`}>
        <rect x="2" y="6" width="12" height="8" rx="1" fill={color} />
        <circle cx="8" cy="5" r="2.2" fill={color} />
      </g>
    </svg>
  );
}

type Props = {
  active?: boolean;
};

export function BrickLinkPage({ active = true }: Props) {
  const { t, locale } = useI18n();
  const { format, parse } = useMoney();
  const { confirm, dialog } = useConfirm();
  const [tab, setTab] = useState<Tab>("in");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [orders, setOrders] = useState<BricklinkOrder[]>([]);
  const [imported, setImported] = useState<string[]>([]);
  const [openOrder, setOpenOrder] = useState<string | null>(null);
  const [orderItems, setOrderItems] = useState<BricklinkOrderItem[]>([]);
  const [orderMessages, setOrderMessages] = useState<BricklinkOrderMessage[]>([]);
  const [messagesReady, setMessagesReady] = useState(false);
  const [storeRows, setStoreRows] = useState<StoreCompareRow[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [locationId, setLocationId] = useState("");
  const [feedbackDir, setFeedbackDir] = useState<"in" | "out">("in");
  const [feedback, setFeedback] = useState<BricklinkFeedback[]>([]);
  const [replyDraft, setReplyDraft] = useState<Record<number, string>>({});
  const [postOrderId, setPostOrderId] = useState("");
  const [postRating, setPostRating] = useState("0");
  const [postComment, setPostComment] = useState("");
  const [priceDraft, setPriceDraft] = useState<Record<string, string>>({});
  const [storeLocationId, setStoreLocationId] = useState("");
  const [storeQuery, setStoreQuery] = useState("");
  const [storeType, setStoreType] = useState("");
  const [storeListed, setStoreListed] = useState<"" | "yes" | "no">("");
  const [storeUsed, setStoreUsed] = useState<"" | "N" | "U">("");
  const [zoomSrc, setZoomSrc] = useState<string | null>(null);
  const [storeLoaded, setStoreLoaded] = useState(false);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [ratings, setRatings] = useState<BricklinkMemberRatings | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const askedRef = useRef("");
  const [listRow, setListRow] = useState<StoreCompareRow | null>(null);
  const [listIds, setListIds] = useState<number[]>([]);
  const [noteDraft, setNoteDraft] = useState<Record<number, string>>({});
  const [skuCheck, setSkuCheck] = useState<string | null>(null);
  const [skuCheckTone, setSkuCheckTone] = useState<"ok" | "error">("ok");
  const itemsPanelRef = useRef<HTMLDivElement>(null);
  const messagesPanelRef = useRef<HTMLDivElement>(null);
  const ordersPanelRef = useRef<HTMLDivElement>(null);
  const listPanelRef = useRef<HTMLDivElement>(null);

  function scrollToPanel(node: HTMLElement | null) {
    node?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const loadImported = useCallback(async () => {
    setImported(await listBricklinkImported());
  }, []);

  useEffect(() => {
    if (!openOrder) return;
    scrollToPanel(itemsPanelRef.current);
  }, [openOrder, messagesReady]);

  useEffect(() => {
    if (!listRow) return;
    const node = listPanelRef.current;
    if (!node) return;
    const frame = window.requestAnimationFrame(() => {
      node.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [listRow]);

  useEffect(() => {
    if (!active) return;
    void loadImported().catch((err: unknown) => setError(errorMessage(err)));
    void listLocations()
      .then((rows) => {
        setLocations(rows);
        setLocationId((current) => current || String(rows[0]?.id ?? ""));
      })
      .catch((err: unknown) => setError(errorMessage(err)));
  }, [active, loadImported]);

  useEffect(() => {
    if (!active) return;
    void openSavedTab(tab);
    // Load disk cache when the BrickLink page or tab opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, tab]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  function brickLabel(brick: string) {
    if (brick === "yellow") return t("bl.brick.yellow");
    if (brick === "blue") return t("bl.brick.blue");
    if (brick === "green") return t("bl.brick.green");
    if (brick === "red") return t("bl.brick.red");
    if (brick === "purple") return t("bl.brick.purple");
    if (brick === "darkTurquoise") return t("bl.brick.darkTurquoise");
    if (brick === "orange") return t("bl.brick.orange");
    if (brick === "darkPink") return t("bl.brick.darkPink");
    if (brick === "tan") return t("bl.brick.tan");
    if (brick === "violet") return t("bl.brick.violet");
    return brick;
  }

  function fetchAgeLabel(at: string) {
    const age = priceAge(at, now);
    if (!age) return formatDateTime(at);
    if (age.unit === "sec") return t("prices.ageSec", { n: age.n });
    if (age.unit === "min") return t("prices.ageMin", { n: age.n });
    if (age.unit === "hour") return t("prices.ageHour", { n: age.n });
    return t("prices.ageDay", { n: age.n });
  }

  function isStale(at: string | null) {
    if (!at) return true;
    const age = priceAge(at, now);
    return !age || age.unit === "day";
  }

  async function maybeAskRefresh(kind: string, at: string | null, refresh: () => Promise<void>) {
    if (!isStale(at) || askedRef.current === kind) return;
    askedRef.current = kind;
    const ok = await confirm({
      title: t("bl.staleTitle"),
      message: at
        ? t("bl.staleAsk", { when: formatDateTime(at) })
        : t("bl.staleNever"),
      confirmLabel: t("bl.refreshNow"),
      cancelLabel: t("bl.keepSaved"),
      danger: false,
    });
    if (ok) await refresh();
  }

  async function showSavedOrders(direction: "in" | "out") {
    const saved = await listBricklinkSavedOrders(direction);
    setOrders(saved.rows);
    setFetchedAt(saved.fetchedAt);
    setOpenOrder(null);
    setOrderItems([]);
    setOrderMessages([]);
    setMessagesReady(false);
    return saved.fetchedAt;
  }

  async function loadOrders(direction: "in" | "out") {
    setBusy(true);
    setError(null);
    try {
      setOrders(await listBricklinkOrders(direction));
      const saved = await listBricklinkSavedOrders(direction);
      setFetchedAt(saved.fetchedAt);
      setOpenOrder(null);
      setOrderItems([]);
      setOrderMessages([]);
      setMessagesReady(false);
      await loadImported();
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function closeItems() {
    setOpenOrder(null);
    setOrderItems([]);
    setOrderMessages([]);
    setMessagesReady(false);
  }

  async function showItems(orderId: string) {
    setBusy(true);
    setError(null);
    try {
      setOpenOrder(orderId);
      setOrderItems([]);
      setOrderMessages([]);
      setMessagesReady(false);
      setOrderItems(await getBricklinkOrderItems(orderId));
      setOrderMessages(await getBricklinkOrderMessages(orderId));
      setMessagesReady(true);
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function importReceived(order: BricklinkOrder) {
    setBusy(true);
    setError(null);
    try {
      const [detail, items, stock] = await Promise.all([
        getBricklinkOrder(order.orderId),
        getBricklinkOrderItems(order.orderId),
        listInventory({ status: "IN_STOCK" }),
      ]);
      const taken = new Set<number>();
      const lines: { inventoryItemId: number; salePriceGrosze: number }[] = [];
      for (const line of items) {
        const copies = pickStockCopies(stock, line, taken);
        if (copies.length < line.quantity) {
          throw new Error(t("bl.missingStock", { sku: line.sku, need: line.quantity, have: copies.length }));
        }
        for (const copy of copies) {
          taken.add(copy.id);
          lines.push({
            inventoryItemId: copy.id,
            salePriceGrosze: line.unitPriceGrosze ?? 0,
          });
        }
      }
      if (lines.length === 0) {
        throw new Error(t("bl.emptyOrder"));
      }
      const [first, ...rest] = lines;
      await createSale({
        inventoryItemId: first.inventoryItemId,
        saleDate: orderDate(detail.dateOrdered || order.dateOrdered),
        channel: "BrickLink",
        salePriceGrosze: first.salePriceGrosze,
        commissionGrosze: 0,
        shippingCostGrosze: 0,
        packagingCostGrosze: 0,
        otherCostsGrosze: 0,
        notes: t("bl.orderNote", { id: order.orderId, currency: detail.currency || order.currency }),
        customerId: null,
        customer: {
          name: detail.buyerName || order.buyerName || `BrickLink ${order.orderId}`,
          nick: detail.buyerName || order.buyerName || null,
          company: null,
          phone: null,
          email: null,
          address: null,
          street: null,
          postalCode: null,
          city: null,
          country: null,
          shippingNote: null,
          nip: null,
          notes: null,
        },
        extraItems: rest,
        shippingChargedGrosze: detail.shippingGrosze ?? 0,
      });
      setImported(await markBricklinkImported("in", order.orderId));
      notifyDataChanged();
      setNotice(t("bl.importedSale", { id: order.orderId }));
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function receiptFromOrder(order: BricklinkOrder, loc: number) {
    const [detail, items] = await Promise.all([
      getBricklinkOrder(order.orderId),
      getBricklinkOrderItems(order.orderId),
    ]);
    if (items.length === 0) {
      throw new Error(t("bl.emptyOrder"));
    }
    await createReceipt({
      quantity: items[0]?.quantity ?? 1,
      unitCostGrosze: items[0]?.unitPriceGrosze ?? 0,
      locationId: loc,
      purchaseDate: orderDate(detail.dateOrdered || order.dateOrdered),
      vendor: detail.sellerName || order.sellerName || order.storeName,
      notes: t("bl.orderNote", { id: order.orderId, currency: detail.currency || order.currency }),
      extraCostsGrosze: detail.shippingGrosze ?? 0,
      lines: items.map((line) => ({
        sku: line.sku,
        name: line.name || line.sku,
        productType: line.productType,
        quantity: line.quantity,
        unitCostGrosze: line.unitPriceGrosze ?? 0,
        conditionLabel: line.newOrUsed.toUpperCase() === "U" ? "Used" : "New",
      })),
    });
    setImported(await markBricklinkImported("out", order.orderId));
  }

  async function importPlaced(order: BricklinkOrder) {
    const loc = Number(locationId);
    if (!loc) {
      setError(t("bl.needLocation"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await receiptFromOrder(order, loc);
      notifyDataChanged();
      setNotice(t("bl.importedReceipt", { id: order.orderId }));
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function importAllPlaced() {
    const loc = Number(locationId);
    if (!loc) {
      setError(t("bl.needLocation"));
      return;
    }
    const pendingIds = placedOrdersToImport(orders, imported);
    const pending = orders.filter((order) => pendingIds.includes(order.orderId));
    if (pending.length === 0) {
      setNotice(t("bl.nothingToImport"));
      return;
    }
    const ok = await confirm({
      title: t("bl.importAllTitle"),
      message: t("bl.importAllConfirm", { count: pending.length }),
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    let importedCount = 0;
    const failed: string[] = [];
    try {
      for (const [index, order] of pending.entries()) {
        setNotice(
          t("bl.importAllProgress", {
            current: index + 1,
            total: pending.length,
            id: order.orderId,
          }),
        );
        try {
          await receiptFromOrder(order, loc);
          importedCount += 1;
        } catch (err: unknown) {
          failed.push(`${order.orderId}: ${errorMessage(err)}`);
        }
      }
      if (importedCount > 0) notifyDataChanged();
      if (failed.length > 0) {
        setError(
          t("bl.importAllPartial", {
            ok: importedCount,
            total: pending.length,
            errors: failed.join("; "),
          }),
        );
      } else {
        setNotice(t("bl.importAllDone", { count: importedCount }));
      }
    } finally {
      setBusy(false);
    }
  }

  async function applyStoreRows(store: Awaited<ReturnType<typeof listBricklinkStore>>, location: string) {
    const loc = Number(location);
    const stock = await listInventory({ status: "IN_STOCK", locationId: loc || null });
    setStoreRows(compareStore(stock, store));
    setStoreLoaded(true);
    setListRow(null);
  }

  async function showSavedStore(location = storeLocationId) {
    const saved = await listBricklinkSavedStore();
    setFetchedAt(saved.fetchedAt);
    if (!saved.fetchedAt && saved.rows.length === 0) {
      setStoreRows([]);
      setStoreLoaded(false);
      return saved.fetchedAt;
    }
    await applyStoreRows(saved.rows, location);
    return saved.fetchedAt;
  }

  async function loadStore(location = storeLocationId) {
    setBusy(true);
    setError(null);
    try {
      const store = await listBricklinkStore();
      await applyStoreRows(store, location);
      const saved = await listBricklinkSavedStore();
      setFetchedAt(saved.fetchedAt);
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function typeLabel(type: string) {
    const key = productTypeLabelKey(type);
    if (key) return t(key);
    return customProductTypeName(type) ?? type;
  }

  function apiMark() {
    const hint = t("bl.apiQuota");
    return (
      <span className="bl-api-mark" title={hint} role="img" aria-label={hint}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path
            d="M4.2 11.6h7.4a2.5 2.5 0 0 0 .3-5 3.5 3.5 0 0 0-6.7-1A2.5 2.5 0 0 0 4.2 11.6Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <path
            d="M8 6.8v4.4M6.3 9.6 8 11.3l1.7-1.7"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    );
  }

  function apiAction(label: string) {
    return (
      <>
        {label}
        {apiMark()}
      </>
    );
  }

  function feedbackRating(rating: number) {
    if (rating === 0) return { text: t("bl.praise"), color: "#30d158" };
    if (rating === 2) return { text: t("bl.complaint"), color: "var(--danger)" };
    return { text: t("bl.neutral"), color: undefined };
  }

  const visibleStoreRows = useMemo(
    () => filterStoreRows(storeRows, storeQuery, storeType, storeListed, storeUsed),
    [storeRows, storeQuery, storeType, storeListed, storeUsed],
  );

  const visibleFeedback = useMemo(
    () => [...feedback].sort((a, b) => b.dateRated.localeCompare(a.dateRated)),
    [feedback],
  );

  function draftPrice(row: StoreCompareRow): number | null {
    const raw = priceDraft[row.key];
    if (raw != null && raw.trim()) {
      const parsed = parse(raw);
      return typeof parsed === "number" ? parsed : null;
    }
    return row.localPriceGrosze ?? row.storePriceGrosze;
  }

  function rowSellGrosze(row: StoreCompareRow): number | null {
    const raw = priceDraft[row.key];
    if (raw != null && raw.trim()) {
      const parsed = parse(raw);
      return typeof parsed === "number" ? parsed : null;
    }
    return row.storePriceGrosze ?? row.localPriceGrosze;
  }

  function formatMarginPct(marginBps: number): string {
    const text = (marginBps / 100).toFixed(1);
    return `${locale === "en" ? text : text.replace(".", ",")}%`;
  }

  function openListReview(row: StoreCompareRow) {
    setListRow(row);
    setListIds(row.copies.map((copy) => copy.id));
    setNoteDraft(Object.fromEntries(row.copies.map((copy) => [copy.id, copy.notes ?? ""])));
    setSkuCheck(null);
  }

  async function saveCopyNotes(copy: InventoryItem) {
    const notes = (noteDraft[copy.id] ?? "").trim() || null;
    if ((copy.notes ?? null) === notes) return;
    try {
      const saved = await updateInventoryItem(copy.id, {
        purchasePriceGrosze: copy.purchasePriceGrosze,
        purchaseDate: copy.purchaseDate,
        purchaseSource: copy.purchaseSource,
        conditionLabel: copy.conditionLabel,
        marketValueGrosze: copy.marketValueGrosze,
        locationId: copy.locationId,
        status: copy.status,
        notes,
        receivedFree: copy.receivedFree,
      });
      setListRow((current) =>
        current
          ? {
              ...current,
              copies: current.copies.map((row) => (row.id === saved.id ? { ...row, notes: saved.notes } : row)),
            }
          : current,
      );
      notifyDataChanged();
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  function rowPhotoCopy(row: StoreCompareRow) {
    return row.copies.find((copy) => copy.displayPhotoId || copy.photoCount > 0) ?? row.copies[0] ?? null;
  }

  function rowThumb(row: StoreCompareRow) {
    const copy = rowPhotoCopy(row);
    if (!copy) return <CatalogThumb sku={row.sku} alt={row.name} onZoom={setZoomSrc} />;
    return (
      <StockPhotoThumb
        inventoryItemId={copy.id}
        productSku={copy.productSku}
        productImagePath={copy.productImagePath}
        photoCount={copy.photoCount}
        displayPhotoId={copy.displayPhotoId ?? copy.firstPhotoId}
        onZoom={setZoomSrc}
      />
    );
  }

  async function checkSku(row: StoreCompareRow) {
    setBusy(true);
    setError(null);
    try {
      const found = await lookupCatalogSku(row.sku, row.productType);
      const sameName = found.name.trim().toLowerCase() === row.name.trim().toLowerCase();
      const sameType = found.productType.trim().toUpperCase() === row.productType.trim().toUpperCase();
      setSkuCheckTone(sameName && sameType ? "ok" : "error");
      setSkuCheck(
        !sameName
          ? t("bl.skuMismatch", { name: found.name })
          : !sameType
            ? t("bl.skuTypeMismatch", { type: typeLabel(found.productType) })
            : t("bl.skuOk", { name: found.name, type: typeLabel(found.productType) }),
      );
    } catch (err: unknown) {
      setSkuCheckTone("error");
      setSkuCheck(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function listOffer(row: StoreCompareRow) {
    const price = draftPrice(row);
    const qty = listIds.length;
    if (!price || price <= 0 || row.localQty <= 0) {
      setError(t("bl.needPrice"));
      return;
    }
    if (qty <= 0) {
      setError(t("bl.needCopy"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await createBricklinkStoreItem({
        sku: row.sku,
        productType: row.productType,
        quantity: qty,
        unitPriceGrosze: price,
        conditionLabel: row.conditionLabel,
      });
      setNotice(t("bl.listed", { sku: row.sku }));
      setListRow(null);
      await loadStore();
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function syncOffer(row: StoreCompareRow) {
    if (row.storeId == null) return;
    const price = draftPrice(row);
    const delta = row.localQty - row.storeQty;
    const ok = await confirm({
      title: t("bl.syncTitle"),
      message: t("bl.syncConfirm", { sku: row.sku, qty: row.localQty }),
      confirmLabel: t("bl.sync"),
      danger: false,
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await updateBricklinkStoreItem(row.storeId, delta === 0 ? null : delta, price);
      setNotice(t("bl.synced", { sku: row.sku }));
      await loadStore();
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function removeOffer(row: StoreCompareRow) {
    if (row.storeId == null) return;
    const ok = await confirm({
      title: t("bl.deleteTitle"),
      message: t("bl.deleteConfirm", { sku: row.sku }),
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await deleteBricklinkStoreItem(row.storeId);
      setNotice(t("bl.deleted", { sku: row.sku }));
      await loadStore();
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function showSavedFeedback(direction: "in" | "out") {
    setError(null);
    try {
      setFeedbackDir(direction);
      const saved = await listBricklinkSavedFeedback(direction);
      setFeedback(saved.rows);
      setFetchedAt(saved.fetchedAt);
      const savedRatings = await listBricklinkSavedRatings();
      setRatings(savedRatings.rows);
      return saved.fetchedAt;
    } catch (err: unknown) {
      setError(errorMessage(err));
      return null;
    }
  }

  async function loadFeedback(direction: "in" | "out") {
    setBusy(true);
    setError(null);
    try {
      setFeedbackDir(direction);
      setFeedback(await listBricklinkFeedback(direction));
      const saved = await listBricklinkSavedFeedback(direction);
      setFetchedAt(saved.fetchedAt);
      setRatings(await fetchBricklinkMemberRatings());
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function openSavedTab(next: Tab) {
    askedRef.current = "";
    try {
      if (next === "in" || next === "out") {
        const at = await showSavedOrders(next);
        await maybeAskRefresh(`orders.${next}`, at, () => loadOrders(next));
        return;
      }
      if (next === "store") {
        const at = await showSavedStore();
        await maybeAskRefresh("store", at, () => loadStore());
        return;
      }
      const at = await showSavedFeedback(feedbackDir);
      const ratingsAt = (await listBricklinkSavedRatings()).fetchedAt;
      const askAt = isStale(at) ? at : isStale(ratingsAt) ? ratingsAt : at;
      await maybeAskRefresh("feedback", askAt, () => loadFeedback(feedbackDir));
    } catch (err: unknown) {
      setError(errorMessage(err));
    }
  }

  async function sendReply(row: BricklinkFeedback) {
    const reply = (replyDraft[row.feedbackId] ?? "").trim();
    if (!reply) {
      setError(t("bl.needReply"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await replyBricklinkFeedback(row.feedbackId, reply);
      setNotice(t("bl.replied"));
      await loadFeedback("in");
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function sendFeedback() {
    const comment = postComment.trim();
    if (!postOrderId.trim() || !comment) {
      setError(t("bl.needFeedback"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await postBricklinkFeedback(postOrderId.trim(), Number(postRating), comment);
      setPostComment("");
      setNotice(t("bl.posted"));
      await loadFeedback("out");
    } catch (err: unknown) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const importedKey = (direction: "in" | "out", orderId: string) => `${direction}:${orderId}`;

  function blLink(href: string | null, label: string, title: string) {
    if (!href || !label) return label || "—";
    return (
      <button
        type="button"
        className="sku-link"
        title={title}
        onClick={() => void openExternalUrl(href)}
      >
        {label}
      </button>
    );
  }

  return (
    <div className="flex min-h-full flex-col gap-4">
      {dialog}
      <StatusOk
        tone="error"
        text={error}
        onClose={() => setError(null)}
        autoMs={3000}
        closeErrors
      />
      <StatusOk text={notice} onClose={() => setNotice(null)} persist={busy} autoMs={3000} />
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            ["in", "bl.tabIn"],
            ["out", "bl.tabOut"],
            ["store", "bl.tabStore"],
            ["feedback", "bl.tabFeedback"],
          ] as const
        ).map(([id, key]) => (
          <button
            key={id}
            type="button"
            className={`app-btn ${tab === id ? "app-btn-primary" : "app-btn-secondary"}`}
            onClick={() => {
              setTab(id);
              closeItems();
            }}
          >
            {t(key)}
          </button>
        ))}
      </div>

      {tab === "in" || tab === "out" ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <div className="app-card flex flex-wrap items-end gap-3 p-3">
            <button
              type="button"
              className="app-btn app-btn-primary"
              disabled={busy}
              onClick={() => void loadOrders(tab)}
            >
              {apiAction(t("bl.loadOrders"))}
            </button>
            <p className="app-muted text-sm" title={fetchedAt ? formatDateTime(fetchedAt) : undefined}>
              {fetchedAt ? t("bl.lastFetch", { when: fetchAgeLabel(fetchedAt) }) : t("bl.neverFetch")}
            </p>
            {tab === "out" ? (
              <>
                <PinnedSelect
                  label={t("bl.location")}
                  value={locationId}
                  onChange={setLocationId}
                  options={locations.map((row) => ({
                    value: String(row.id),
                    label: locationLabel(row),
                  }))}
                />
                <button
                  type="button"
                  className="app-btn app-btn-secondary"
                  disabled={busy || orders.length === 0}
                  onClick={() => void importAllPlaced()}
                >
                  {apiAction(t("bl.importAll"))}
                </button>
              </>
            ) : null}
          </div>
          <div ref={ordersPanelRef} className="app-table-wrap shrink-0 scroll-mt-6">
            <table className="app-table">
              <thead>
                <tr>
                  <th>{t("bl.orderId")}</th>
                  <th>{t("bl.date")}</th>
                  <th>{tab === "in" ? t("bl.buyer") : t("bl.seller")}</th>
                  <th>{t("bl.status")}</th>
                  <th>{t("bl.total")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => {
                  const done = imported.includes(importedKey(tab, order.orderId));
                  const orderUrl = bricklinkOrderUrl(order.orderId);
                  const partyName =
                    tab === "in" ? order.buyerName : order.sellerName || order.storeName;
                  const partyUrl = bricklinkStoreUrl(
                    tab === "in" ? order.buyerName : order.sellerName,
                  );
                  return (
                    <tr key={order.orderId}>
                      <td>
                        {blLink(orderUrl, order.orderId, t("bl.openOrder", { id: order.orderId }))}
                      </td>
                      <td>{order.dateOrdered ? formatDate(orderDate(order.dateOrdered)) : "—"}</td>
                      <td>
                        {blLink(partyUrl, partyName, t("bl.openStore", { name: partyName }))}
                      </td>
                      <td>
                        {blLink(orderUrl, order.status, t("bl.openOrder", { id: order.orderId }))}
                      </td>
                      <td>
                        {order.grandtotalGrosze != null ? format(order.grandtotalGrosze) : "—"}
                        {order.currency ? ` ${order.currency}` : ""}
                      </td>
                      <td className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="app-btn app-btn-secondary"
                          disabled={busy}
                          onClick={() => void showItems(order.orderId)}
                        >
                          {apiAction(t("bl.items"))}
                        </button>
                        <button
                          type="button"
                          className="app-btn app-btn-primary"
                          disabled={busy || done}
                          onClick={() => void (tab === "in" ? importReceived(order) : importPlaced(order))}
                        >
                          {done ? t("bl.imported") : apiAction(t("bl.import"))}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {openOrder ? (
            <div ref={itemsPanelRef} className="flex min-h-0 flex-col gap-2 scroll-mt-6">
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="app-btn app-btn-secondary"
                    title={t("bl.openOrder", { id: openOrder })}
                    onClick={() => {
                      const href = bricklinkOrderUrl(openOrder);
                      if (href) void openExternalUrl(href);
                    }}
                  >
                    {t("bl.itemsFor", { id: openOrder })}
                  </button>
                  <button
                    type="button"
                    className="app-btn app-btn-secondary"
                    disabled={!messagesReady}
                    onClick={() => scrollToPanel(messagesPanelRef.current)}
                  >
                    {t("bl.messages")}
                  </button>
                  <button
                    type="button"
                    className="app-btn app-btn-secondary"
                    aria-label={t("bl.up")}
                    title={t("bl.up")}
                    onClick={() => scrollToPanel(ordersPanelRef.current)}
                  >
                    ↑ {t("bl.up")}
                  </button>
                </div>
                <button
                  type="button"
                  className="app-ok-close"
                  aria-label={t("common.close")}
                  onClick={closeItems}
                >
                  ×
                </button>
              </div>
              <div className="app-table-wrap min-h-0 flex-1">
                <table className="app-table">
                  <thead>
                    <tr>
                      <th />
                      <th>SKU</th>
                      <th>{t("bl.name")}</th>
                      <th>{t("field.type")}</th>
                      <th>{t("bl.qty")}</th>
                      <th>{t("bl.price")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orderItems.map((line, index) => (
                      <tr key={`${line.sku}-${index}`}>
                        <td>
                          <CatalogThumb
                            sku={line.sku}
                            src={line.imageUrl}
                            alt={line.name}
                            onZoom={setZoomSrc}
                          />
                        </td>
                        <td>
                          <SkuLink sku={line.sku} productType={line.productType} />
                        </td>
                        <td>{line.name}</td>
                        <td>{typeLabel(line.productType)}</td>
                        <td>{line.quantity}</td>
                        <td>{line.unitPriceGrosze != null ? format(line.unitPriceGrosze) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {messagesReady ? (
                <div ref={messagesPanelRef} className="flex flex-col gap-2 scroll-mt-6 pb-[70vh]">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="app-btn app-btn-secondary"
                      title={t("bl.openOrder", { id: openOrder })}
                      onClick={() => {
                        const href = bricklinkOrderUrl(openOrder);
                        if (href) void openExternalUrl(href);
                      }}
                    >
                      {t("bl.messagesFor", { id: openOrder })}
                    </button>
                    <button
                      type="button"
                      className="app-btn app-btn-secondary"
                      aria-label={t("bl.backToItems")}
                      title={t("bl.backToItems")}
                      onClick={() => scrollToPanel(itemsPanelRef.current)}
                    >
                      ↑ {t("bl.up")}
                    </button>
                  </div>
                  {orderMessages.length === 0 ? (
                    <p className="app-muted text-sm">{t("bl.noMessages")}</p>
                  ) : (
                    <div className="flex flex-col gap-3">
                      {orderMessages.map((message, index) => (
                        <div key={`${message.dateSent}-${index}`} className="app-card p-3">
                          <p className="text-sm">
                            {t("bl.messageFrom")}: {message.from || "—"} · {t("bl.messageTo")}:{" "}
                            {message.to || "—"}
                            {message.dateSent ? ` · ${formatDateTime(message.dateSent)}` : ""}
                          </p>
                          {message.subject ? (
                            <p className="text-sm">
                              {t("bl.messageSubject")}: {message.subject}
                            </p>
                          ) : null}
                          <p className="whitespace-pre-wrap">{message.body || "—"}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === "store" ? (
        <div className="flex flex-col gap-3">
          <div className="app-card flex flex-wrap items-end gap-3 p-3">
            <button
              type="button"
              className="app-btn app-btn-primary"
              disabled={busy}
              onClick={() => void loadStore()}
            >
              {apiAction(t("bl.loadStore"))}
            </button>
            <p className="app-muted text-sm" title={fetchedAt ? formatDateTime(fetchedAt) : undefined}>
              {fetchedAt ? t("bl.lastFetch", { when: fetchAgeLabel(fetchedAt) }) : t("bl.neverFetch")}
            </p>
            <div className="flex items-end gap-1">
              <PinnedSelect
                label={t("bl.storeWarehouse")}
                value={storeLocationId}
                onChange={(next) => {
                  setStoreLocationId(next);
                  if (storeLoaded) void showSavedStore(next);
                }}
                options={[
                  { value: "", label: t("locations.allWarehouses") },
                  ...locations.map((row) => ({
                    value: String(row.id),
                    label: locationLabel(row),
                  })),
                ]}
              />
            </div>
          </div>
          <FilterToolbar
            query={storeQuery}
            onQueryChange={setStoreQuery}
            searchPlaceholder={t("filter.searchPlaceholder")}
            filters={[
              {
                id: "type",
                pinned: true,
                label: t("field.type"),
                value: storeType,
                onChange: setStoreType,
                options: [
                  { value: "", label: t("type.all") },
                  ...builtinProductTypeOptions().map((row) => ({
                    value: row.value,
                    label: row.labelKey ? t(row.labelKey) : row.value,
                  })),
                ],
              },
              {
                id: "listed",
                pinned: true,
                label: t("bl.tabStore"),
                value: storeListed,
                onChange: (value) => setStoreListed(value as "" | "yes" | "no"),
                options: [
                  { value: "", label: t("common.all") },
                  { value: "yes", label: t("bl.listedYes") },
                  { value: "no", label: t("bl.listedNo") },
                ],
              },
              {
                id: "condition",
                pinned: true,
                label: t("field.condition"),
                value: storeUsed,
                onChange: (value) => setStoreUsed(value as "" | "N" | "U"),
                options: [
                  { value: "", label: t("common.all") },
                  { value: "N", label: t("status.new") },
                  { value: "U", label: t("status.used") },
                ],
              },
            ]}
          />
          <div className="app-table-wrap">
            <table className="app-table">
              <thead>
                <tr>
                  <th />
                  <th>SKU</th>
                  <th>{t("bl.name")}</th>
                  <th>{t("field.type")}</th>
                  <th className="bl-qty-col">{t("bl.localQty")}</th>
                  <th className="bl-qty-col">{t("bl.storeQty")}</th>
                  <th>{t("bl.purchasePrice")}</th>
                  <th>{t("acc.margin")}</th>
                  <th>{t("bl.storePrice")}</th>
                  <th>{t("bl.listPrice")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {visibleStoreRows.map((row) => {
                  const buyGrosze = storeBuyGrosze(row.copies);
                  const margin = storeMargin(buyGrosze, rowSellGrosze(row));
                  return (
                  <tr key={row.key}>
                    <td>
                      {rowThumb(row)}
                    </td>
                    <td>
                      <SkuLink sku={row.sku} productType={row.productType} />
                    </td>
                    <td>{row.name}</td>
                    <td>{typeLabel(row.productType)}</td>
                    <td className="bl-qty-col">{row.localQty}</td>
                    <td className="bl-qty-col">{row.storeQty}</td>
                    <td>{buyGrosze != null ? format(buyGrosze) : "—"}</td>
                    <td>
                      {margin ? (
                        <>
                          <span style={{ color: marginToneColor(marginTone(margin.marginBps)) }}>
                            {formatMarginPct(margin.marginBps)}
                          </span>
                          {" · "}
                          <span
                            style={{
                              color:
                                margin.profitGrosze < 0
                                  ? "var(--danger)"
                                  : margin.profitGrosze > 0
                                    ? "#30d158"
                                    : undefined,
                            }}
                          >
                            {format(margin.profitGrosze)}
                          </span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>{row.storePriceGrosze != null ? format(row.storePriceGrosze) : "—"}</td>
                    <td>
                      <input
                        className="app-input"
                        value={priceDraft[row.key] ?? ""}
                        placeholder={
                          row.localPriceGrosze != null ? format(row.localPriceGrosze) : ""
                        }
                        onChange={(event) =>
                          setPriceDraft((current) => ({ ...current, [row.key]: event.target.value }))
                        }
                      />
                    </td>
                    <td className="flex flex-wrap gap-2">
                      {row.storeId == null && row.localQty > 0 ? (
                        <button
                          type="button"
                          className="app-btn app-btn-primary"
                          disabled={busy}
                          onClick={() => openListReview(row)}
                        >
                          {t("bl.list")}
                        </button>
                      ) : null}
                      {row.storeId != null ? (
                        <>
                          <button
                            type="button"
                            className="app-btn app-btn-secondary"
                            disabled={busy}
                            onClick={() => void syncOffer(row)}
                          >
                            {apiAction(t("bl.sync"))}
                          </button>
                          <button
                            type="button"
                            className="app-btn app-btn-secondary"
                            disabled={busy}
                            onClick={() => void removeOffer(row)}
                          >
                            {apiAction(t("bl.delete"))}
                          </button>
                        </>
                      ) : null}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {listRow ? (
            <div ref={listPanelRef} className="app-card flex min-h-0 flex-col gap-3 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm">{t("bl.listReview")}</p>
                <button
                  type="button"
                  className="app-ok-close"
                  aria-label={t("common.close")}
                  onClick={() => setListRow(null)}
                >
                  ×
                </button>
              </div>
              <div className="flex flex-wrap items-start gap-3">
                {rowThumb(listRow)}
                <div className="min-w-0 flex-1">
                  <p>
                    <SkuLink sku={listRow.sku} productType={listRow.productType} /> · {listRow.name}
                  </p>
                  <p className="app-muted text-sm">
                    {typeLabel(listRow.productType)} · {listRow.conditionLabel || "—"} ·{" "}
                    {t("bl.localQty")}: {listRow.localQty}
                    {listRow.copies[0]?.productReleaseYear
                      ? ` · ${t("field.year")}: ${listRow.copies[0].productReleaseYear}`
                      : ""}
                    {listRow.copies[0]?.productPieceCount
                      ? ` · ${t("field.pieces")}: ${listRow.copies[0].productPieceCount}`
                      : ""}
                  </p>
                  <button
                    type="button"
                    className="app-btn app-btn-secondary mt-2"
                    disabled={busy}
                    onClick={() => void checkSku(listRow)}
                  >
                    {apiAction(t("bl.checkSku"))}
                  </button>
                  <StatusOk
                    className="mt-2"
                    tone={skuCheckTone}
                    text={skuCheck}
                    autoMs={3000}
                    closeErrors
                    onClose={() => setSkuCheck(null)}
                  />
                </div>
              </div>
              <p className="text-sm">{t("bl.listCopies")}</p>
              <div className="app-table-wrap">
                <table className="app-table">
                  <thead>
                    <tr>
                      <th />
                      <th />
                      <th>{t("field.instance")}</th>
                      <th>{t("field.condition")}</th>
                      <th>{t("field.warehouse")}</th>
                      <th>{t("field.purchase")}</th>
                      <th>{t("field.purchaseDate")}</th>
                      <th>{t("field.valuation")}</th>
                      <th>{t("bl.customPhoto")}</th>
                      <th>{t("field.notes")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {listRow.copies.map((copy) => (
                      <tr key={copy.id}>
                        <td>
                          <input
                            type="checkbox"
                            checked={listIds.includes(copy.id)}
                            onChange={(event) =>
                              setListIds((current) =>
                                event.target.checked
                                  ? [...current, copy.id]
                                  : current.filter((id) => id !== copy.id),
                              )
                            }
                          />
                        </td>
                        <td>
                          <StockPhotoThumb
                            inventoryItemId={copy.id}
                            productSku={copy.productSku}
                            productImagePath={copy.productImagePath}
                            photoCount={copy.photoCount}
                            displayPhotoId={copy.displayPhotoId ?? copy.firstPhotoId}
                            onZoom={setZoomSrc}
                          />
                        </td>
                        <td>
                          <InstanceAppLink inventoryItemId={copy.id}>
                            {copy.instanceNumber || "—"}
                          </InstanceAppLink>
                        </td>
                        <td>{copy.conditionLabel || "—"}</td>
                        <td>{copy.locationName || "—"}</td>
                        <td>{format(copy.purchasePriceGrosze)}</td>
                        <td>{copy.purchaseDate ? formatDate(copy.purchaseDate) : "—"}</td>
                        <td>{copy.marketValueGrosze ? format(copy.marketValueGrosze) : "—"}</td>
                        <td>{copy.photoCount > 0 ? "✓" : "—"}</td>
                        <td>
                          <input
                            className="app-input min-w-[10rem]"
                            value={noteDraft[copy.id] ?? ""}
                            onChange={(event) =>
                              setNoteDraft((current) => ({
                                ...current,
                                [copy.id]: event.target.value,
                              }))
                            }
                            onBlur={() => void saveCopyNotes(copy)}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1 text-sm">
                  <span className="app-muted">{t("bl.listPrice")}</span>
                  <input
                    className="app-input"
                    value={priceDraft[listRow.key] ?? ""}
                    placeholder={
                      listRow.localPriceGrosze != null ? format(listRow.localPriceGrosze) : ""
                    }
                    onChange={(event) =>
                      setPriceDraft((current) => ({ ...current, [listRow.key]: event.target.value }))
                    }
                  />
                </label>
                <button
                  type="button"
                  className="app-btn app-btn-primary"
                  disabled={busy || listIds.length === 0}
                  onClick={() => void listOffer(listRow)}
                >
                  {apiAction(t("bl.listSelected", { qty: listIds.length }))}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === "feedback" ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <div className="app-card flex flex-wrap items-end gap-3 p-3">
            <button
              type="button"
              className={`app-btn ${feedbackDir === "in" ? "app-btn-primary" : "app-btn-secondary"}`}
              disabled={busy}
              onClick={() => void showSavedFeedback("in")}
            >
              {t("bl.feedbackIn")}
            </button>
            <button
              type="button"
              className={`app-btn ${feedbackDir === "out" ? "app-btn-primary" : "app-btn-secondary"}`}
              disabled={busy}
              onClick={() => void showSavedFeedback("out")}
            >
              {t("bl.feedbackOut")}
            </button>
            <button
              type="button"
              className="app-btn app-btn-secondary"
              disabled={busy}
              onClick={() => void loadFeedback(feedbackDir)}
            >
              {apiAction(t("bl.refreshFeedback"))}
            </button>
            <p className="app-muted text-sm" title={fetchedAt ? formatDateTime(fetchedAt) : undefined}>
              {fetchedAt ? t("bl.lastFetch", { when: fetchAgeLabel(fetchedAt) }) : t("bl.neverFetch")}
            </p>
            <div className="ml-auto flex flex-wrap items-center gap-3 text-sm">
              <span className="inline-flex items-center gap-1">
                {t("bl.userRating")}: {ratings ? ratings.feedbackRating : "—"}
                {ratings?.awardBrick ? (
                  <button
                    type="button"
                    className="inline-flex items-center"
                    title={`${t("bl.awardBrick")}: ${brickLabel(ratings.awardBrick)}`}
                    aria-label={`${t("bl.awardBrick")}: ${brickLabel(ratings.awardBrick)}`}
                    onClick={() => void openExternalUrl("https://www.bricklink.com/help.asp?helpID=54")}
                  >
                    <BrickIcon color={BRICK_FILL[ratings.awardBrick] ?? BRICK_FILL.yellow} />
                  </button>
                ) : null}
              </span>
              <span className="inline-flex items-center gap-1">
                {t("bl.storeRating")}:{" "}
                {ratings?.storePraisePct != null ? (
                  <>
                    <span className="inline-flex items-center gap-0.5" aria-hidden>
                      {[0, 1, 2, 3, 4].map((index) => (
                        <BrickIcon
                          key={index}
                          color={BRICK_FILL.store}
                          fill={storeBrickFill(ratings.storePraisePct ?? 0, index)}
                        />
                      ))}
                    </span>
                    {`${locale === "en" ? ratings.storePraisePct.toFixed(1) : ratings.storePraisePct.toFixed(1).replace(".", ",")}%`}
                  </>
                ) : (
                  "—"
                )}
              </span>
            </div>
          </div>
          <div className="app-card flex flex-wrap items-end gap-3 p-3">
            <label className="flex flex-col gap-1 text-sm">
              {t("bl.orderId")}
              <input
                className="app-input"
                value={postOrderId}
                onChange={(event) => setPostOrderId(event.target.value)}
              />
            </label>
            <PinnedSelect
              label={t("bl.rating")}
              value={postRating}
              onChange={setPostRating}
              options={[
                { value: "0", label: t("bl.praise") },
                { value: "1", label: t("bl.neutral") },
                { value: "2", label: t("bl.complaint") },
              ]}
            />
            <label className="flex min-w-[16rem] flex-1 flex-col gap-1 text-sm">
              {t("bl.comment")}
              <input
                className="app-input"
                value={postComment}
                onChange={(event) => setPostComment(event.target.value)}
              />
            </label>
            <button
              type="button"
              className="app-btn app-btn-primary"
              disabled={busy}
              onClick={() => void sendFeedback()}
            >
              {apiAction(t("bl.postFeedback"))}
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {visibleFeedback.map((row) => (
              <div key={row.feedbackId} className="app-card p-3">
                <p className="text-sm">
                  #
                  {blLink(
                    bricklinkOrderUrl(row.orderId),
                    row.orderId,
                    t("bl.openOrder", { id: row.orderId }),
                  )}{" "}
                  · {blLink(bricklinkStoreUrl(row.from), row.from, t("bl.openStore", { name: row.from }))}{" "}
                  · {row.dateRated ? formatDate(orderDate(row.dateRated)) : "—"}
                  {" · "}
                  <span style={{ color: feedbackRating(row.rating).color }}>
                    {feedbackRating(row.rating).text}
                  </span>
                </p>
                <p>{row.comment || "—"}</p>
                {row.reply ? <p className="app-muted text-sm">{row.reply}</p> : null}
                {feedbackDir === "in" && !row.reply ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <input
                      className="app-input min-w-[16rem] flex-1"
                      value={replyDraft[row.feedbackId] ?? ""}
                      onChange={(event) =>
                        setReplyDraft((current) => ({
                          ...current,
                          [row.feedbackId]: event.target.value,
                        }))
                      }
                    />
                    <button
                      type="button"
                      className="app-btn app-btn-secondary"
                      disabled={busy}
                      onClick={() => void sendReply(row)}
                    >
                      {apiAction(t("bl.reply"))}
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {zoomSrc
        ? createPortal(
            <div className="confirm-root" role="presentation">
              <button
                type="button"
                className="confirm-backdrop"
                aria-label={t("common.close")}
                onClick={() => setZoomSrc(null)}
              />
              <img src={zoomSrc} alt="" className="stock-thumb-zoom" />
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
