import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { SortTh } from "../../components/SortTh";
import { StatusOk } from "../../components/StatusOk";
import { useConfirm } from "../../components/ConfirmDialog";
import { ConditionSelect } from "../../components/ConditionSelect";
import { FilterToolbar } from "../../components/FilterToolbar";
import { ProductTypeSelect } from "../../components/ProductTypeSelect";
import { SkuLink } from "../../components/SkuLink";
import { customProductTypeName } from "../../lib/productTypes";
import { rebrickableSkuFromDescription } from "../../lib/skuLinks";
import { type MessageKey, useI18n } from "../../i18n";
import { errorMessage } from "../../lib/api";
import { useDataReload } from "../../lib/dataEvents";
import { locationLabel } from "../../lib/locationLabel";
import { listLocations } from "../../lib/locationsApi";
import { useMoney } from "../../lib/CurrencyProvider";
import { MONEY_INPUT_MAX_LEN, limitMoneyDraft } from "../../lib/money";
import { PageBar } from "../../components/PageBar";
import { PriceStamp } from "../../components/PriceStamp";
import { pageSlice, useFitPage } from "../../lib/useFitPage";
import { ensureCatalogPhoto, fillFromCatalog } from "../../lib/catalogLookup";
import { loadPriceStamps, mergePriceStamps, stampsFromRows } from "../../lib/priceFetchStamp";
import { CatalogThumb } from "../../components/CatalogThumb";
import { listInventory } from "../../lib/inventoryApi";
import { enqueueFetchBatch } from "../../lib/fetchQueue";
import {
  connectedAccountsStatus,
  refreshWantedPrices,
  refreshWantedPricesBrickowl,
  type ConnectedAccountsStatus,
} from "../../lib/settingsApi";
import { loadWantedBlUsed, loadWantedBoUsed } from "../../lib/wantedPrefs";
import {
  subscribeWishlistDealFocus,
  takeWishlistDealFocus,
} from "../../lib/wishlistDealFocus";
import {
  createProduct,
  deleteProduct,
  listProducts,
  listWishlist,
  markWanted,
  updateProduct,
} from "../../lib/productsApi";
import { createReceipt } from "../../lib/receiptsApi";
import type { Location } from "../../types/location";
import {
  hasWantedMarketPrice,
  isCheapestWanted,
  quotedMarketGrosze,
  isWantedDeal,
  productTypeLabelKey,
  type Product,
  type ProductType,
} from "../../types/product";

function isImportNote(notes: string | null): boolean {
  if (!notes) return false;
  return /Import KlockoRadar|Wanted Rebrickable|Wanted BrickLink|^Wanted list$/i.test(
    notes,
  );
}

function notesForManualAdd(typed: string, existing: string | null): string | null {
  const trimmed = typed.trim();
  if (trimmed) return trimmed;
  if (isImportNote(existing)) return null;
  return existing;
}

function formatInput(grosze: number): string {
  const zloty = Math.trunc(grosze / 100);
  const grosz = Math.abs(grosze % 100);
  if (grosz === 0) return String(zloty);
  return `${zloty},${String(grosz).padStart(2, "0")}`;
}

function todayIso(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function WishlistPage({ active = true }: { active?: boolean }) {
  const { t } = useI18n();
  const { format, parse } = useMoney();
  const { confirm, dialog } = useConfirm();
  const [rows, setRows] = useState<Product[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<ProductType | "">("");
  const [priceFilter, setPriceFilter] = useState("");
  const [sortBy, setSortBy] = useState("sku:asc");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  useEffect(() => {
    if (!active) setFormOpen(false);
  }, [active]);
  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const [productType, setProductType] = useState<ProductType>("SET");
  const [series, setSeries] = useState("");
  const [releaseYear, setReleaseYear] = useState("");
  const [pieceCount, setPieceCount] = useState("");
  const [notes, setNotes] = useState("");
  const [targetPrice, setTargetPrice] = useState("");
  const [wantedQty, setWantedQty] = useState("1");
  const [receiveId, setReceiveId] = useState<number | null>(null);
  const [receiveQty, setReceiveQty] = useState("1");
  const [receiveCost, setReceiveCost] = useState("");
  const [receiveLocationId, setReceiveLocationId] = useState("");
  const [receiveCondition, setReceiveCondition] = useState("New");
  const [receiveFree, setReceiveFree] = useState(false);
  const [catalogImagePath, setCatalogImagePath] = useState<string | null>(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [blUsed] = useState(() => loadWantedBlUsed());
  const [boUsed] = useState(() => loadWantedBoUsed());
  const [accounts, setAccounts] = useState<ConnectedAccountsStatus | null>(null);
  const [zoomSrc, setZoomSrc] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const { ref: tableRef, pageSize } = useFitPage(0, 56);

  const load = useCallback(async () => {
    try {
      const wishlist = await listWishlist();
      setRows(wishlist);
      setError(null);
      setLoading(false);
      const [locationRows, accountStatus] = await Promise.all([
        listLocations(),
        connectedAccountsStatus(),
      ]);
      setLocations(locationRows);
      setAccounts(accountStatus);
      if (locationRows.length > 0) {
        setReceiveLocationId((current) => current || String(locationRows[0].id));
      }
    } catch (err) {
      setError(errorMessage(err));
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useDataReload(load);

  useEffect(() => {
    const apply = () => {
      const focus = takeWishlistDealFocus();
      if (!focus) return;
      setPriceFilter(focus.dealOnly ? "deal" : "");
    };
    apply();
    return subscribeWishlistDealFocus(apply);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const next = rows.filter((row) => {
      if (typeFilter && row.productType !== typeFilter) return false;
      if (priceFilter === "deal") {
        if (!isWantedDeal(row)) return false;
      } else if (priceFilter === "above") {
        if (!hasWantedMarketPrice(row) || isWantedDeal(row) || row.wantedPriceGrosze == null) {
          return false;
        }
      } else if (priceFilter === "none") {
        if (hasWantedMarketPrice(row)) return false;
      }
      if (!q) return true;
      return (
        row.sku.toLowerCase().includes(q) ||
        row.name.toLowerCase().includes(q) ||
        (row.series?.toLowerCase().includes(q) ?? false)
      );
    });
    const [sortKey, sortDir] = sortBy.split(":");
    const dir = sortDir === "desc" ? -1 : 1;
    next.sort((a, b) => {
      const av =
        sortKey === "name"
          ? a.name
          : sortKey === "year"
            ? a.releaseYear ?? -1
          : sortKey === "pieces"
            ? a.pieceCount ?? -1
          : sortKey === "target"
            ? a.wantedPriceGrosze ?? -1
            : sortKey === "bl"
              ? a.blPriceGrosze ?? -1
              :         sortKey === "bo"
          ? a.boPriceGrosze ?? -1
          : sortKey === "qty"
            ? a.wantedQty ?? 1
            : sortKey === "stock"
              ? a.inWarehouseCount ?? 0
              : sortKey === "photo"
                ? a.imagePath
                  ? 1
                  : 0
                : a.sku;
      const bv =
        sortKey === "name"
          ? b.name
          : sortKey === "year"
            ? b.releaseYear ?? -1
          : sortKey === "pieces"
            ? b.pieceCount ?? -1
          : sortKey === "target"
            ? b.wantedPriceGrosze ?? -1
            : sortKey === "bl"
              ? b.blPriceGrosze ?? -1
              : sortKey === "bo"
                ? b.boPriceGrosze ?? -1
                : sortKey === "qty"
                  ? b.wantedQty ?? 1
                  : sortKey === "stock"
                    ? b.inWarehouseCount ?? 0
                    : sortKey === "photo"
                      ? b.imagePath
                        ? 1
                        : 0
                      : b.sku;
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return 0;
    });
    return next;
  }, [query, rows, typeFilter, priceFilter, sortBy]);

  const paged = useMemo(
    () => pageSlice(filtered, page, pageSize),
    [filtered, page, pageSize],
  );

  useEffect(() => {
    setPage(0);
  }, [query, typeFilter, priceFilter, sortBy]);

  useEffect(() => {
    if (page !== paged.page) setPage(paged.page);
  }, [page, paged.page]);

  function resetAddForm() {
    setSku("");
    setName("");
    setProductType("SET");
    setSeries("");
    setReleaseYear("");
    setPieceCount("");
    setNotes("");
    setTargetPrice("");
    setWantedQty("1");
    setEditingId(null);
    setCatalogImagePath(null);
  }

  async function onLookupSku() {
    if (!sku.trim()) return;
    setLookupBusy(true);
    try {
      await enqueueFetchBatch([
        {
          kind: "sku",
          label: sku.trim(),
          run: async () => {
            const found = await fillFromCatalog(sku.trim(), productType);
            setSku(found.sku);
            setName(found.name);
            setProductType(found.productType);
            setSeries(found.series);
            setReleaseYear(found.releaseYear);
            setPieceCount(found.pieceCount);
            const imagePath = found.imagePath ?? (await ensureCatalogPhoto(found.sku));
            setCatalogImagePath(imagePath);
            setMessage(
              imagePath
                ? `${t("catalog.fetchOk", { source: found.source, name: found.name })} ${t("catalog.photoSaved")}`
                : t("catalog.fetchOk", { source: found.source, name: found.name }),
            );
          },
        },
      ], { skipCap: true });
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLookupBusy(false);
    }
  }

  function startEdit(product: Product) {
    setEditingId(product.id);
    setSku(product.sku);
    setName(product.name);
    setProductType(product.productType);
    setSeries(product.series ?? "");
    setReleaseYear(product.releaseYear != null ? String(product.releaseYear) : "");
    setPieceCount(product.pieceCount != null ? String(product.pieceCount) : "");
    setNotes(isImportNote(product.notes) ? "" : (product.notes ?? ""));
    setTargetPrice(
      product.wantedPriceGrosze != null ? formatInput(product.wantedPriceGrosze) : "",
    );
    setWantedQty(String(product.wantedQty || 1));
    setFormOpen(true);
  }

  async function onRefreshBl() {
    if (!accounts?.bricklink.connected) {
      setError(t("err.notConnected", { name: "BrickLink" }));
      return;
    }
    setBusy(true);
    try {
      let result = { updated: 0, failed: 0 };
      const batch = await enqueueFetchBatch([
        {
          kind: "prices",
          label: "BrickLink",
          run: async () => {
            result = await refreshWantedPrices(blUsed);
          },
        },
      ]);
      if (batch !== "ran") {
        setMessage(batch === "queued" ? t("api.capQueued") : null);
        return;
      }
      setMessage(
        t("wishlist.refreshBlOk", { updated: result.updated, failed: result.failed }),
      );
      await load();
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onRefreshBo() {
    if (!accounts?.brickowl.connected) {
      setError(t("err.notConnected", { name: "BrickOwl" }));
      return;
    }
    setBusy(true);
    try {
      let result = { updated: 0, failed: 0 };
      const batch = await enqueueFetchBatch([
        {
          kind: "prices",
          label: "BrickOwl",
          run: async () => {
            result = await refreshWantedPricesBrickowl(boUsed);
          },
        },
      ]);
      if (batch !== "ran") {
        setMessage(batch === "queued" ? t("api.capQueued") : null);
        return;
      }
      setMessage(
        t("wishlist.refreshBoOk", { updated: result.updated, failed: result.failed }),
      );
      await load();
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onAdd(event: FormEvent) {
    event.preventDefault();
    if (!sku.trim() || !name.trim()) {
      setError(t("err.skuNameRequired"));
      return;
    }
    setBusy(true);
    try {
      let wantedPriceGrosze: number | null = null;
      if (targetPrice.trim()) {
        const parsed = parse(targetPrice.trim());
        if (typeof parsed === "string") {
          setError(t(parsed as MessageKey));
          return;
        }
        wantedPriceGrosze = parsed;
      }
      const qty = Number.parseInt(wantedQty, 10);
      if (!Number.isInteger(qty) || qty < 1) {
        setError(t("err.qtyPositive"));
        return;
      }
      if (qty > 999) {
        setError(t("err.qtyMax"));
        return;
      }

      const imagePath =
        catalogImagePath ?? (sku.trim() ? await ensureCatalogPhoto(sku.trim()) : null);

      if (editingId != null) {
        const current = rows.find((row) => row.id === editingId);
        await updateProduct(editingId, {
          sku: sku.trim(),
          name: name.trim(),
          productType,
          series: series.trim() || null,
          releaseYear: /^\d{4}$/.test(releaseYear.trim())
            ? Number(releaseYear)
            : (current?.releaseYear ?? null),
          pieceCount: /^\d+$/.test(pieceCount.trim())
            ? Number(pieceCount)
            : (current?.pieceCount ?? null),
          imagePath: imagePath ?? current?.imagePath ?? null,
          description: current?.description ?? null,
          notes: notesForManualAdd(notes, current?.notes ?? null),
          wanted: true,
          wantedPriceGrosze,
          wantedQty: qty,
        });
        setMessage(t("catalog.saved"));
        resetAddForm();
        setFormOpen(false);
        await load();
        setError(null);
        return;
      }

      const matches = await listProducts({ query: sku.trim() });
      const existing = matches.find(
        (product) => product.sku.toLowerCase() === sku.trim().toLowerCase(),
      );
      if (existing) {
        if (existing.wanted) {
          setError(t("wishlist.alreadyWanted"));
          await load();
          return;
        }
        const stock = await listInventory({
          productId: existing.id,
          status: "IN_STOCK",
        });
        await updateProduct(existing.id, {
          sku: existing.sku,
          name: name.trim() || existing.name,
          productType,
          series: series.trim() || existing.series,
          releaseYear: /^\d{4}$/.test(releaseYear.trim()) ? Number(releaseYear) : existing.releaseYear,
          pieceCount: /^\d+$/.test(pieceCount.trim()) ? Number(pieceCount) : existing.pieceCount,
          imagePath: imagePath ?? existing.imagePath,
          description: existing.description,
          notes: notesForManualAdd(notes, existing.notes),
          wanted: true,
          wantedPriceGrosze,
          wantedQty: qty,
        });
        setMessage(t("wishlist.markedWanted", { count: stock.length }));
        resetAddForm();
        setFormOpen(false);
        setReceiveId(existing.id);
        if (wantedPriceGrosze != null) {
          setReceiveCost(formatInput(wantedPriceGrosze));
        }
        await load();
        setError(null);
        return;
      }

      await createProduct({
        sku: sku.trim(),
        name: name.trim(),
        productType,
        series: series.trim() || null,
        releaseYear: /^\d{4}$/.test(releaseYear.trim()) ? Number(releaseYear) : null,
        pieceCount: /^\d+$/.test(pieceCount.trim()) ? Number(pieceCount) : null,
        imagePath,
        description: null,
        notes: notesForManualAdd(notes, null),
        wanted: true,
        wantedPriceGrosze,
        wantedQty: qty,
      });
      setMessage(t("msg.wishlistAdded", { sku: sku.trim() }));
      resetAddForm();
      setFormOpen(false);
      await load();
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(product: Product) {
    const ok = await confirm({
      title: t("wishlist.deleteTitle"),
      message: t("confirm.deleteWishlistMsg", {
        sku: product.sku,
        name: product.name,
      }),
      confirmLabel: t("common.delete"),
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await markWanted(product.id, false);
      const stock = (product.inWarehouseCount ?? 0) + (product.soldCount ?? 0);
      if (stock === 0) {
        await deleteProduct(product.id);
      }
      setMessage(t("wishlist.unmarked", { sku: product.sku }));
      setError(null);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onReceive(product: Product) {
    const resolvedLocationId =
      receiveLocationId || (locations[0] ? String(locations[0].id) : "");
    if (!resolvedLocationId) {
      setError(t("err.noWarehouse"));
      return;
    }
    const qty = Number(receiveQty);
    if (!Number.isInteger(qty) || qty <= 0) {
      setError(t("err.qtyPositive"));
      return;
    }
    if (qty > 999) {
      setError(t("err.qtyMax"));
      return;
    }
    const cost = parse(receiveCost.trim() || "0");
    if (typeof cost === "string") {
      setError(t(cost as MessageKey));
      return;
    }
    const removeWanted = await confirm({
      title: t("wishlist.receiveBtn"),
      message: t("wishlist.unwantAsk", { sku: product.sku }),
      confirmLabel: t("wishlist.unwantRemove"),
      cancelLabel: t("wishlist.unwantKeep"),
      danger: true,
    });
    setBusy(true);
    try {
      const created = await createReceipt({
        sku: product.sku,
        name: product.name,
        productType: product.productType,
        series: product.series,
        quantity: qty,
        unitCostGrosze: cost,
        locationId: Number(resolvedLocationId),
        purchaseDate: todayIso(),
        vendor: null,
        notes: "Z Wishlist",
        conditionLabel: receiveCondition,
        receivedFree: receiveFree,
      });
      if (removeWanted) {
        await markWanted(product.id, false);
      }
      setReceiveCondition("New");
      setReceiveFree(false);
      setMessage(
        t("msg.wishlistReceived", {
          count: created.items.length,
          sku: product.sku,
          price: format(cost * qty),
        }),
      );
      setReceiveId(null);
      setReceiveQty("1");
      setReceiveCost("");
      await load();
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      {dialog}
      <StatusOk tone="error" text={error} onClose={() => setError(null)} />
      <StatusOk text={message} onClose={() => setMessage(null)} />

      <div className="app-card overflow-hidden">
        <button
          type="button"
          className={`app-disclosure${formOpen ? " is-open" : ""}`}
          aria-expanded={formOpen}
          onClick={() => {
            if (formOpen) resetAddForm();
            setFormOpen((v) => !v);
          }}
        >
          <span>
            <span className="app-disclosure-title">
              {editingId != null ? t("wishlist.editTitle") : t("wishlist.addTitle")}
            </span>
            <span className="app-disclosure-sub block">{t("wishlist.addSub")}</span>
          </span>
          <span className={`app-disclosure-chevron${formOpen ? " is-open" : ""}`} aria-hidden>
            ▸
          </span>
        </button>
        {formOpen ? (
          <form
            onSubmit={onAdd}
            className="grid gap-3 border-t border-[var(--border)] p-5 md:grid-cols-2"
          >
            <label className="flex flex-col gap-1 text-sm">
              <span className="app-muted">{t("field.sku")} *</span>
              <div className="flex gap-2">
                <input
                  className="app-input flex-1"
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  placeholder="75301"
                  required
                />
                <button
                  type="button"
                  className="app-btn app-btn-secondary shrink-0"
                  disabled={!sku.trim() || lookupBusy || busy}
                  onClick={() => void onLookupSku()}
                >
                  {t("catalog.fetchApi")}
                </button>
                {sku.trim() ? (
                  <SkuLink
                    sku={sku.trim()}
                    productType={productType}
                    className="app-btn app-btn-secondary shrink-0"
                  >
                    {t("settings.skuCatalog")}
                  </SkuLink>
                ) : null}
              </div>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="app-muted">{t("field.name")} *</span>
              <input
                className="app-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="app-muted">{t("field.type")}</span>
              <ProductTypeSelect
                value={productType}
                onChange={(value) => setProductType(value as ProductType)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="app-muted">{t("field.series")}</span>
              <input
                className="app-input"
                value={series}
                onChange={(e) => setSeries(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="app-muted">{t("field.year")}</span>
              <input
                className="app-input"
                value={releaseYear}
                inputMode="numeric"
                onChange={(e) => setReleaseYear(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="app-muted">{t("field.pieces")}</span>
              <input
                className="app-input"
                value={pieceCount}
                inputMode="numeric"
                onChange={(e) => setPieceCount(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="app-muted">{t("wishlist.targetPrice")}</span>
              <input
                className="app-input"
                value={targetPrice}
                maxLength={MONEY_INPUT_MAX_LEN}
                onChange={(e) => setTargetPrice(limitMoneyDraft(e.target.value))}
                placeholder="0,00"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="app-muted">{t("wishlist.wantQty")}</span>
              <input
                className="app-input"
                type="number"
                min={1}
                max={999}
                value={wantedQty}
                onChange={(e) => setWantedQty(e.target.value)}
              />
            </label>
            <label className="md:col-span-2 flex flex-col gap-1 text-sm">
              <span className="app-muted">{t("field.note")}</span>
              <input
                className="app-input"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>
            <div className="md:col-span-2 flex gap-2">
              <button type="submit" disabled={busy} className="app-btn app-btn-primary">
                {editingId != null ? t("common.save") : t("common.add")}
              </button>
              <button
                type="button"
                className="app-btn app-btn-secondary"
                onClick={() => {
                  resetAddForm();
                  setFormOpen(false);
                }}
              >
                {t("common.cancel")}
              </button>
            </div>
          </form>
        ) : null}
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[16rem] flex-1">
      <FilterToolbar
            query={query}
            onQueryChange={setQuery}
            searchPlaceholder={t("filter.searchPlaceholder")}
            filters={[
              {
                id: "type",
                label: t("field.type"),
                value: typeFilter,
                onChange: (value) => setTypeFilter(value as ProductType | ""),
                options: [
                  { value: "", label: t("type.all") },
                  { value: "SET", label: t("type.set") },
                  { value: "FIGURE", label: t("type.figure") },
                  { value: "PART", label: t("type.part") },
                ],
              },
              {
                id: "blPrice",
                label: t("wishlist.blPrice"),
                value: priceFilter,
                onChange: setPriceFilter,
                options: [
                  { value: "", label: t("common.all") },
                  { value: "deal", label: t("wishlist.filterDeal") },
                  { value: "above", label: t("wishlist.filterAbove") },
                  { value: "none", label: t("wishlist.filterNoBl") },
                ],
              },
              {
                id: "sort",
                label: t("common.sort"),
                value: sortBy,
                onChange: setSortBy,
                options: [
                  { value: "sku:asc", label: `${t("field.sku")} ↑` },
                  { value: "sku:desc", label: `${t("field.sku")} ↓` },
                  { value: "name:asc", label: `${t("field.name")} ↑` },
                  { value: "year:asc", label: `${t("field.year")} ↑` },
                  { value: "year:desc", label: `${t("field.year")} ↓` },
                  { value: "pieces:asc", label: `${t("field.pieces")} ↑` },
                  { value: "pieces:desc", label: `${t("field.pieces")} ↓` },
                  { value: "target:asc", label: `${t("wishlist.targetPrice")} ↑` },
                  { value: "target:desc", label: `${t("wishlist.targetPrice")} ↓` },
                  { value: "bl:asc", label: `${t("wishlist.blPrice")} ↑` },
                  { value: "bl:desc", label: `${t("wishlist.blPrice")} ↓` },
                  { value: "bo:asc", label: `${t("wishlist.boPrice")} ↑` },
                  { value: "bo:desc", label: `${t("wishlist.boPrice")} ↓` },
                ],
              },
            ]}
          />
        </div>
      </div>

      <div className="wishlist-fetch">
        <div className="wishlist-fetch-group">
          <span
            className="font-medium"
            style={{ color: accounts?.bricklink.connected ? "var(--ok)" : "var(--danger)" }}
          >
            BrickLink
          </span>
          <button
            type="button"
            className="filter-pill"
            disabled={busy || rows.length === 0 || !accounts?.bricklink.connected}
            onClick={() => void onRefreshBl()}
          >
            {t("wishlist.refreshBl")}
          </button>
        </div>
        <div className="wishlist-fetch-group">
          <span
            className="font-medium"
            style={{ color: accounts?.brickowl.connected ? "var(--ok)" : "var(--danger)" }}
          >
            BrickOwl
          </span>
          <button
            type="button"
            className="filter-pill"
            disabled={busy || rows.length === 0 || !accounts?.brickowl.connected}
            onClick={() => void onRefreshBo()}
          >
            {t("wishlist.refreshBo")}
          </button>
        </div>
        <PriceStamp stamps={mergePriceStamps(loadPriceStamps("wanted"), stampsFromRows(rows))} />
      </div>

      <div ref={tableRef} className="app-table-wrap app-table-fit">
        <table className="app-table app-table-compact">
          <thead>
            <tr>
              {(
                [
                  ["photo", t("field.photos")],
                  ["sku", t("field.sku")],
                  ["name", t("field.name")],
                  ["year", t("field.year")],
                  ["pieces", t("field.piecesShort")],
                  ["target", t("wishlist.targetPrice")],
                  ["qty", t("wishlist.wantQty")],
                  ["bl", t("wishlist.blPrice")],
                  ["bo", t("wishlist.boPrice")],
                  ["stock", t("wishlist.stockCol")],
                ] as const
              ).map(([key, label]) => (
                <SortTh
                  key={key}
                  label={label}
                  hint={t("field.sortHint")}
                  active={sortBy.startsWith(`${key}:`)}
                  onClick={() =>
                    setSortBy((cur) => {
                      const [k, d] = cur.split(":");
                      if (k === key) return `${key}:${d === "asc" ? "desc" : "asc"}`;
                      return `${key}:asc`;
                    })
                  }
                />
              ))}
              <th>{t("field.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={11} className="app-muted">
                  {t("common.loading")}
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={11} className="app-muted">
                  {t("common.empty")}
                </td>
              </tr>
            ) : (
              paged.rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <CatalogThumb sku={row.sku} onZoom={setZoomSrc} />
                  </td>
                  <td className="whitespace-nowrap">
                    <SkuLink
                      sku={row.sku}
                      productType={row.productType}
                      rebrickableSku={rebrickableSkuFromDescription(row.description)}
                    />
                  </td>
                  <td>
                    <div className="flex flex-wrap items-center gap-2">
                      <span>{row.name}</span>
                      {isWantedDeal(row) ? (
                        <span className="app-tag-ok ml-0">{t("wishlist.dealTag")}</span>
                      ) : null}
                    </div>
                    <div className="app-muted mt-0.5 text-xs">
                      {(() => {
                        const key = productTypeLabelKey(row.productType);
                        return key
                          ? t(key)
                          : (customProductTypeName(row.productType) ?? row.productType);
                      })()}
                      {row.series ? ` · ${row.series}` : ""}
                      {!isImportNote(row.notes) && row.notes ? ` · ${row.notes}` : ""}
                    </div>
                  </td>
                  <td>{row.releaseYear ?? "—"}</td>
                  <td>{row.pieceCount ?? "—"}</td>
                  <td className="whitespace-nowrap">
                    {row.wantedPriceGrosze != null
                      ? format(row.wantedPriceGrosze)
                      : "—"}
                  </td>
                  <td className="whitespace-nowrap">{row.wantedQty ?? 1}</td>
                  <td className="whitespace-nowrap">
                    {quotedMarketGrosze(row.blPriceGrosze) != null ? (
                      <>
                        <div>
                          {t("price.avg")} {format(quotedMarketGrosze(row.blPriceGrosze) ?? 0)}
                        </div>
                        {quotedMarketGrosze(row.blMinPriceGrosze) != null ? (
                          <div className="app-muted text-xs">
                            {t("price.minOffer")} {format(quotedMarketGrosze(row.blMinPriceGrosze) ?? 0)}
                          </div>
                        ) : null}
                        {isCheapestWanted(row, "bl") ? (
                          <span className="app-tag-ok ml-0">{t("wishlist.cheapest")}</span>
                        ) : null}
                      </>
                    ) : (
                      <span className="app-tag-info ml-0">{t("wishlist.noPrice")}</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap">
                    {quotedMarketGrosze(row.boPriceGrosze) != null ? (
                      <>
                        <div>
                          {t("price.avg")} {format(quotedMarketGrosze(row.boPriceGrosze) ?? 0)}
                        </div>
                        {quotedMarketGrosze(row.boMinPriceGrosze) != null ? (
                          <div className="app-muted text-xs">
                            {t("price.minOffer")} {format(quotedMarketGrosze(row.boMinPriceGrosze) ?? 0)}
                          </div>
                        ) : null}
                        {isCheapestWanted(row, "bo") ? (
                          <span className="app-tag-ok ml-0">{t("wishlist.cheapest")}</span>
                        ) : null}
                      </>
                    ) : (
                      <span className="app-tag-info ml-0">{t("wishlist.noPrice")}</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap">
                    {row.inWarehouseCount ?? 0}
                    <span className="app-muted"> / {row.soldCount ?? 0}</span>
                  </td>
                  <td>
                    <div className="flex flex-wrap gap-3">
                      <button
                        type="button"
                        className="text-[var(--accent)] hover:underline disabled:opacity-50"
                        disabled={busy}
                        onClick={() => startEdit(row)}
                      >
                        {t("common.edit")}
                      </button>
                      <button
                        type="button"
                        className="text-[var(--accent)] hover:underline disabled:opacity-50"
                        disabled={busy}
                        onClick={() => {
                          setReceiveId((id) => (id === row.id ? null : row.id));
                          setReceiveCondition("New");
                          if (row.wantedPriceGrosze != null) {
                            setReceiveCost(formatInput(row.wantedPriceGrosze));
                          }
                        }}
                      >
                        {t("wishlist.receiveBtn")}
                      </button>
                      <button
                        type="button"
                        className="text-[var(--danger)] hover:underline disabled:opacity-50"
                        disabled={busy}
                        onClick={() => void onDelete(row)}
                      >
                        {t("common.delete")}
                      </button>
                    </div>
                    {receiveId === row.id ? (
                      <div className="mt-2 flex flex-wrap items-end gap-2 rounded-xl bg-[var(--surface-2)] p-2">
                        <label className="flex flex-col gap-1 text-xs">
                          <span className="app-muted">{t("field.qty")}</span>
                          <input
                            className="app-input w-20"
                            type="number"
                            min={1}
                            max={999}
                            value={receiveQty}
                            onChange={(e) => setReceiveQty(e.target.value)}
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs">
                          <span className="app-muted">{t("field.priceEach")}</span>
                          <input
                            className="app-input w-28"
                            value={receiveCost}
                            maxLength={MONEY_INPUT_MAX_LEN}
                            onChange={(e) => setReceiveCost(limitMoneyDraft(e.target.value))}
                            placeholder="0"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs">
                          <span className="app-muted">{t("field.condition")}</span>
                          <ConditionSelect value={receiveCondition} onChange={setReceiveCondition} />
                        </label>
                        <label className="flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            checked={receiveFree}
                            onChange={(e) => setReceiveFree(e.target.checked)}
                          />
                          {t("field.receivedFree")}
                        </label>
                        <label className="flex flex-col gap-1 text-xs">
                          <span className="app-muted">{t("field.warehouse")}</span>
                          <select
                            className="app-input"
                            value={receiveLocationId}
                            onChange={(e) => setReceiveLocationId(e.target.value)}
                          >
                            {locations.map((location) => (
                              <option key={location.id} value={location.id}>
                                {locationLabel(location)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button
                          type="button"
                          className="app-btn app-btn-primary"
                          disabled={busy}
                          onClick={() => void onReceive(row)}
                        >
                          {t("wishlist.receive")}
                        </button>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <PageBar page={paged.page} pages={paged.pages} total={filtered.length} onPage={setPage} />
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
