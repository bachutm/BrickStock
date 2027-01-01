import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ColumnPicker } from "../../components/ColumnPicker";
import { FilterDrop } from "../../components/FilterDrop";
import { FilterToolbar } from "../../components/FilterToolbar";
import { InfoHover } from "../../components/InfoHover";
import { PageBar } from "../../components/PageBar";
import { StatusOk } from "../../components/StatusOk";
import { type MessageKey, useI18n } from "../../i18n";
import {
  loadStockColumns,
  orderedVisibleStockColumns,
  saveStockColumns,
  type StockColumn,
  type StockColumnPrefs,
} from "../../lib/stockColumns";
import {
  groupStockBySku,
  loadStockGroupBySku,
  saveStockGroupBySku,
  stockGroupSame,
  type StockSkuGroup,
} from "../../lib/stockGroups";
import { openWarehousePreview } from "../../lib/warehousePreview";
import { InstanceAppLink } from "../../components/InstanceAppLink";
import { NameWarehouseLink } from "../../components/NameWarehouseLink";
import { SkuLink } from "../../components/SkuLink";
import { errorMessage } from "../../lib/api";
import { useDataReload } from "../../lib/dataEvents";
import { listInventory } from "../../lib/inventoryApi";
import {
  subscribeVatSaleFocus,
  takeVatSaleFocus,
  type VatSaleBucket,
} from "../../lib/vatSaleFocus";
import { locationLabel } from "../../lib/locationLabel";
import { listLocations } from "../../lib/locationsApi";
import { useMoney } from "../../lib/CurrencyProvider";
import type { InventoryItem } from "../../types/inventory";
import { statusLabelKey } from "../../types/inventory";
import { ITEM_CONDITIONS, type ItemCondition } from "../../lib/condition";
import type { Location } from "../../types/location";
import { conditionDisplay } from "../../lib/condition";
import { customProductTypeName, productTypeLabelKey } from "../../types/product";
import {
  builtinProductTypeOptions,
  listCustomProductTypes,
} from "../../lib/productTypes";
import { pageSlice, useFitPage } from "../../lib/useFitPage";
import { StockPhotoThumb } from "../../components/StockPhotoThumb";
import { ItemDetailModal } from "./ItemDetailModal";
import { itemDetailSlot } from "../../lib/modalSlot";
import { PurchaseDocMark } from "../../components/PurchaseDocMark";
import {
  itemHasPurchaseDoc,
  listPurchaseDocMarks,
  type PurchaseDocMarks,
} from "../../lib/accountingApi";

export function StockPage() {
  const { t } = useI18n();
  const { format } = useMoney();
  const [locations, setLocations] = useState<Location[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [docMarks, setDocMarks] = useState<PurchaseDocMarks | null>(null);
  const [query, setQuery] = useState("");
  const [queryDebounced, setQueryDebounced] = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [productTypeFilter, setProductTypeFilter] = useState("");
  const [seriesFilter, setSeriesFilter] = useState("");
  const [seriesOptions, setSeriesOptions] = useState<string[]>([]);
  const [conditionFilters, setConditionFilters] = useState<ItemCondition[]>([]);
  const conditionFilter = conditionFilters.join(",");
  const [photosFilter, setPhotosFilter] = useState("");
  const [priceFilter, setPriceFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [freeFilter, setFreeFilter] = useState("");
  const [vatFocusIds, setVatFocusIds] = useState<Set<number> | null>(null);
  const [vatBucket, setVatBucket] = useState<VatSaleBucket | null>(null);
  const [conditionOpen, setConditionOpen] = useState(false);
  const conditionRef = useRef<HTMLDetailsElement>(null);
  const [sortBy, setSortBy] = useState("instance_number");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [selected, setSelected] = useState<InventoryItem | null>(null);
  const closeSelected = useRef(() => setSelected(null));
  closeSelected.current = () => setSelected(null);
  const [zoomSrc, setZoomSrc] = useState<string | null>(null);
  const [columns, setColumns] = useState<StockColumnPrefs>(() => loadStockColumns());
  const [groupBySku, setGroupBySku] = useState(() => loadStockGroupBySku());
  const promoView = locations.some(
    (row) => row.kind === "PROMO" && String(row.id) === locationFilter,
  );
  const colOrder = promoView
    ? (["photos", "sku", "name", "type", "purchase"] as StockColumn[])
    : orderedVisibleStockColumns(columns);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const { ref: tableRef, pageSize } = useFitPage(0, 56);
  const [typeOptions, setTypeOptions] = useState<
    Array<{ value: string; label: string }>
  >(() =>
    builtinProductTypeOptions().map((opt) => ({
      value: opt.value,
      label: opt.labelKey ? t(opt.labelKey) : opt.value,
    })),
  );

  useEffect(() => {
    let alive = true;
    void listCustomProductTypes()
      .then((rows) => {
        if (!alive) return;
        setTypeOptions([
          ...builtinProductTypeOptions().map((opt) => ({
            value: opt.value,
            label: opt.labelKey ? t(opt.labelKey) : opt.value,
          })),
          ...rows.map((row) => ({ value: row.code, label: row.name })),
        ]);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [t]);

  const load = useCallback(async () => {
    try {
      const hasPhotos =
        photosFilter === "yes" ? true : photosFilter === "no" ? false : null;
      const [locationRows, inventoryRows, marks] = await Promise.all([
        listLocations(),
        listInventory({
          query: queryDebounced,
          status: "IN_STOCK",
          locationId: locationFilter ? Number(locationFilter) : null,
          productType: productTypeFilter,
          series: seriesFilter,
          conditionLabel: conditionFilter,
          hasPhotos,
          sortBy,
          sortDir,
        }),
        listPurchaseDocMarks().catch(() => null),
      ]);
      setLocations(locationRows);
      setItems(inventoryRows);
      setDocMarks(marks);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [
    queryDebounced,
    locationFilter,
    productTypeFilter,
    seriesFilter,
    conditionFilter,
    photosFilter,
    sortBy,
    sortDir,
  ]);

  useEffect(() => {
    const id = window.setTimeout(() => setQueryDebounced(query), 220);
    return () => window.clearTimeout(id);
  }, [query]);

  useEffect(() => {
    const apply = () => {
      const focus = takeVatSaleFocus();
      if (!focus) return;
      setVatFocusIds(new Set(focus.ids));
      setVatBucket(focus.bucket);
      setQuery("");
      setLocationFilter("");
      setProductTypeFilter("");
      setSeriesFilter("");
      setConditionFilters([]);
      setPhotosFilter("");
      setPriceFilter("");
      setStatusFilter("");
      setFreeFilter("");
      setPage(0);
    };
    apply();
    return subscribeVatSaleFocus(apply);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useDataReload(load);

  useEffect(() => {
    let alive = true;
    void listInventory({
      status: "IN_STOCK",
      locationId: locationFilter ? Number(locationFilter) : null,
    })
      .then((rows) => {
        if (!alive) return;
        const next = [...new Set(rows.map((row) => row.productSeries?.trim()).filter(Boolean))] as string[];
        next.sort((a, b) => a.localeCompare(b));
        setSeriesOptions(next);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [locationFilter]);

  function toggleSort(column: string) {
    if (sortBy === column) {
      setSortDir((dir) => (dir === "asc" ? "desc" : "asc"));
      return;
    }
    setSortBy(column);
    setSortDir(
      column === "purchase_price_grosze" ||
        column === "market_value_grosze" ||
        column === "photo_count"
        ? "desc"
        : "asc",
    );
  }

  function sortMark(column: string): string {
    if (sortBy !== column) return "";
    return sortDir === "asc" ? " ↑" : " ↓";
  }

  const filters = useMemo(
    () => [
      {
        id: "location",
        pinned: true,
        label: t("field.warehouse"),
        value: locationFilter,
        onChange: setLocationFilter,
        options: [
          { value: "", label: t("locations.allWarehouses") },
          ...locations.map((location) => ({
            value: String(location.id),
            label: locationLabel(location),
          })),
        ],
      },
      {
        id: "type",
        pinned: true,
        label: t("field.type"),
        value: productTypeFilter,
        onChange: setProductTypeFilter,
        options: [{ value: "", label: t("type.all") }, ...typeOptions],
      },
      {
        id: "series",
        pinned: true,
        label: t("field.series"),
        value: seriesFilter,
        onChange: setSeriesFilter,
        options: [
          { value: "", label: t("stock.allSeries") },
          ...seriesOptions.map((series) => ({ value: series, label: series })),
        ],
      },
      {
        id: "photos",
        label: t("field.photos"),
        value: photosFilter,
        onChange: setPhotosFilter,
        options: [
          { value: "", label: t("common.all") },
          { value: "yes", label: t("stock.withPhotos") },
          { value: "no", label: t("stock.withoutPhotos") },
        ],
      },
      {
        id: "price",
        label: t("field.valuation"),
        value: priceFilter,
        onChange: setPriceFilter,
        options: [
          { value: "", label: t("common.all") },
          { value: "yes", label: t("valuation.withPrice") },
          { value: "no", label: t("valuation.withoutPrice") },
        ],
      },
      {
        id: "status",
        label: t("field.status"),
        value: statusFilter,
        onChange: setStatusFilter,
        options: [
          { value: "", label: t("common.all") },
          { value: "IN_STOCK", label: t("status.inStock") },
          { value: "RESERVED", label: t("status.reserved") },
        ],
      },
      {
        id: "free",
        label: t("field.receivedFree"),
        value: freeFilter,
        onChange: setFreeFilter,
        options: [
          { value: "", label: t("common.all") },
          { value: "yes", label: t("stock.freeYes") },
          { value: "no", label: t("stock.freeNo") },
        ],
      },
      {
        id: "sort",
        label: t("common.sort"),
        value: `${sortBy}:${sortDir}`,
        onChange: (value: string) => {
          const [nextSort, nextDir] = value.split(":");
          setSortBy(nextSort);
          setSortDir((nextDir as "asc" | "desc") || "asc");
        },
        options: [
          { value: "instance_number:asc", label: `${t("field.instance")} ↑` },
          { value: "instance_number:desc", label: `${t("field.instance")} ↓` },
          { value: "product_sku:asc", label: `${t("field.sku")} ↑` },
          { value: "product_sku:desc", label: `${t("field.sku")} ↓` },
          { value: "product_name:asc", label: `${t("field.name")} ↑` },
          { value: "product_name:desc", label: `${t("field.name")} ↓` },
          { value: "purchase_date:desc", label: t("stock.sortPurchaseDesc") },
          { value: "purchase_date:asc", label: t("stock.sortPurchaseAsc") },
          {
            value: "purchase_price_grosze:desc",
            label: `${t("field.purchaseCost")} ↓`,
          },
          {
            value: "purchase_price_grosze:asc",
            label: `${t("field.purchaseCost")} ↑`,
          },
          { value: "market_value_grosze:desc", label: `${t("field.valuation")} ↓` },
          { value: "market_value_grosze:asc", label: `${t("field.valuation")} ↑` },
        ],
      },
    ],
    [
      t,
      locations,
      locationFilter,
      productTypeFilter,
      seriesFilter,
      seriesOptions,
      photosFilter,
      priceFilter,
      statusFilter,
      freeFilter,
      sortBy,
      sortDir,
    ],
  );

  const visibleItems = useMemo(() => {
    return items.filter((item) => {
      if (vatFocusIds && !vatFocusIds.has(item.id)) return false;
      if (priceFilter === "yes" && !(item.marketValueGrosze > 0)) return false;
      if (priceFilter === "no" && item.marketValueGrosze > 0) return false;
      if (statusFilter && item.status !== statusFilter) return false;
      if (freeFilter === "yes" && !item.receivedFree) return false;
      if (freeFilter === "no" && item.receivedFree) return false;
      return true;
    });
  }, [items, priceFilter, statusFilter, freeFilter, vatFocusIds]);

  const groupedRows = useMemo(
    () => (groupBySku ? groupStockBySku(visibleItems) : visibleItems.map((item) => ({ item, count: 1, members: [item] }))),
    [visibleItems, groupBySku],
  );

  const paged = useMemo(
    () => pageSlice(groupedRows, page, pageSize),
    [groupedRows, page, pageSize],
  );

  useEffect(() => {
    setPage(0);
  }, [query, locationFilter, productTypeFilter, seriesFilter, conditionFilter, photosFilter, priceFilter, statusFilter, freeFilter, sortBy, sortDir, groupBySku]);

  useEffect(() => {
    return () => itemDetailSlot.release(closeSelected.current);
  }, []);

  useEffect(() => {
    if (!selected) return;
    const next = items.find((row) => row.id === selected.id);
    if (next && next !== selected) setSelected(next);
  }, [items, selected]);

  useEffect(() => {
    if (page !== paged.page) setPage(paged.page);
  }, [page, paged.page]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-5">
      <StatusOk tone="error" text={error} onClose={() => setError(null)} />
      <StatusOk text={message} onClose={() => setMessage(null)} />
      <StatusOk
        persist
        text={
          vatBucket === "before"
            ? t("dash.vatFreeListBefore")
            : vatBucket === "after"
              ? t("dash.vatFreeListAfter")
              : null
        }
        onClose={() => {
          setVatFocusIds(null);
          setVatBucket(null);
        }}
      />

      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[16rem] flex-1">
          <FilterToolbar
            query={query}
            onQueryChange={setQuery}
            searchPlaceholder={t("filter.searchPlaceholder")}
            filters={filters}
            menu="dropdown"
            leading={<InfoHover text={t("stock.hint")} />}
            pinnedAfter={{
              id: "location",
              node: (
                <label className="filter-pinned relative">
                  <span className="filter-pinned-label">{t("field.condition")}</span>
                  <details
                    ref={conditionRef}
                    name="filter-pinned"
                    onToggle={(event) => setConditionOpen(event.currentTarget.open)}
                  >
                    <summary className="filter-pinned-select cursor-pointer list-none">
                      {conditionFilters.length > 0
                        ? `${conditionFilters.length}`
                        : t("common.all")}
                    </summary>
                    <FilterDrop
                      open={conditionOpen}
                      anchorRef={conditionRef}
                      label={t("field.condition")}
                    >
                      {ITEM_CONDITIONS.map((condition) => {
                        const on = conditionFilters.includes(condition);
                        return (
                          <label key={condition} className="flex items-center gap-2 px-1 py-1 text-sm">
                            <input
                              type="checkbox"
                              checked={on}
                              onChange={() =>
                                setConditionFilters((current) =>
                                  current.includes(condition)
                                    ? current.filter((row) => row !== condition)
                                    : [...current, condition],
                                )
                              }
                            />
                            {t(
                              condition === "New"
                                ? "status.new"
                                : condition === "Used"
                                  ? "status.used"
                                  : condition === "Sealed"
                                    ? "status.sealed"
                                    : condition === "Complete"
                                      ? "status.complete"
                                      : "status.incomplete",
                            )}
                          </label>
                        );
                      })}
                    </FilterDrop>
                  </details>
                </label>
              ),
            }}
          />
        </div>
        <label className="flex items-center gap-2 pb-1 text-sm">
          <input
            type="checkbox"
            checked={groupBySku}
            onChange={(event) => {
              const next = event.target.checked;
              setGroupBySku(next);
              saveStockGroupBySku(next);
            }}
          />
          {t("stock.groupBySku")}
        </label>
        {promoView ? null : (
          <ColumnPicker
            value={columns}
            onChange={(next) => {
              setColumns(next);
              saveStockColumns(next);
            }}
          />
        )}
      </div>

      <div ref={tableRef} className="app-table-wrap app-table-fit">
        <table className="app-table">
          <thead>
            <tr>
              {colOrder.map((id) => (
                <th key={id}>{stockHeader(id, t, sortBy, sortMark, toggleSort)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={colOrder.length} className="app-muted">
                  {t("common.loading")}
                </td>
              </tr>
            ) : visibleItems.length === 0 ? (
              <tr>
                <td colSpan={colOrder.length} className="app-muted">
                  {t("common.empty")}
                </td>
              </tr>
            ) : (
              paged.rows.map((group) => (
                <tr
                  key={groupBySku ? group.item.productSku.trim().toLowerCase() : group.item.id}
                  className="cursor-pointer hover:bg-[var(--surface-2)]"
                  onClick={() => {
                    if (groupBySku && group.count > 1) {
                      openWarehousePreview(group.item.productSku);
                      return;
                    }
                    itemDetailSlot.take(closeSelected.current);
                    setSelected(group.item);
                  }}
                >
                  {colOrder.map((id) => (
                    <td key={id} className={id === "number" ? "font-medium" : undefined}>
                      {stockCell(
                        id,
                        group.item,
                        t,
                        format,
                        setZoomSrc,
                        docMarks,
                        groupBySku ? group : null,
                      )}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <PageBar page={paged.page} pages={paged.pages} total={groupedRows.length} onPage={setPage} />

      {selected ? (
        <ItemDetailModal
          item={selected}
          allowPhotos
          onClose={() => {
            itemDetailSlot.release(closeSelected.current);
            setSelected(null);
          }}
          onChanged={(next) => {
            if (next) setSelected(next);
            void load();
          }}
        />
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

function conditionLabel(
  label: string | null,
  t: (key: MessageKey) => string,
): string {
  return conditionDisplay(label, t);
}

const SORT_BY: Record<StockColumn, string> = {
  number: "instance_number",
  sku: "product_sku",
  name: "product_name",
  series: "product_series",
  type: "product_type",
  condition: "condition_label",
  warehouse: "location_name",
  status: "status",
  purchase: "purchase_price_grosze",
  valuation: "market_value_grosze",
  photos: "photo_count",
};

const HEADER_KEY: Record<StockColumn, MessageKey> = {
  number: "field.instance",
  sku: "field.sku",
  name: "field.name",
  series: "field.series",
  type: "field.type",
  condition: "field.condition",
  warehouse: "field.warehouse",
  status: "field.status",
  purchase: "field.purchase",
  valuation: "field.valuation",
  photos: "field.photos",
};

function stockHeader(
  id: StockColumn,
  t: (key: MessageKey) => string,
  sortBy: string,
  sortMark: (column: string) => string,
  toggleSort: (column: string) => void,
) {
  const column = SORT_BY[id];
  return (
    <button
      type="button"
      className={`app-th-sort${sortBy === column ? " is-active" : ""}`}
      onClick={() => toggleSort(column)}
    >
      {t(HEADER_KEY[id])}
      {sortMark(column)}
    </button>
  );
}

function stockCell(
  id: StockColumn,
  item: InventoryItem,
  t: (key: MessageKey) => string,
  format: (grosze: number) => string,
  onZoom: (src: string) => void,
  docMarks: PurchaseDocMarks | null,
  group: StockSkuGroup | null = null,
) {
  const grouped = group != null && group.count > 1;
  switch (id) {
    case "number":
      if (grouped) return "—";
      return (
        <span
          onClick={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <InstanceAppLink inventoryItemId={item.id}>{item.instanceNumber || "—"}</InstanceAppLink>
          <PurchaseDocMark show={itemHasPurchaseDoc(item, docMarks)} />
        </span>
      );
    case "sku":
      return (
        <span
          onClick={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <SkuLink sku={item.productSku} productType={item.productType} />
          {group ? <span className="app-muted"> ({group.count})</span> : null}
        </span>
      );
    case "name":
      return (
        <span
          onClick={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <NameWarehouseLink inventoryItemId={item.id} sku={item.productSku}>
            {item.productName}
          </NameWarehouseLink>
        </span>
      );
    case "series":
      return [
        item.productSeries,
        item.productReleaseYear ? String(item.productReleaseYear) : "",
        item.productPieceCount != null ? String(item.productPieceCount) : "",
      ]
        .filter(Boolean)
        .join(" · ") || "—";
    case "type": {
      const key = productTypeLabelKey(item.productType);
      if (key) return t(key);
      return customProductTypeName(item.productType) ?? item.productType;
    }
    case "condition":
      if (grouped && group && !stockGroupSame(group.members, (row) => row.conditionLabel)) return "—";
      return conditionLabel(item.conditionLabel, t);
    case "warehouse":
      if (grouped && group && !stockGroupSame(group.members, (row) => row.locationName)) return "—";
      return item.locationName ?? "—";
    case "status":
      if (grouped && group && !stockGroupSame(group.members, (row) => row.status)) return "—";
      return t(statusLabelKey(item.status));
    case "purchase":
      if (grouped && group) {
        return format(group.members.reduce((sum, row) => sum + row.purchasePriceGrosze, 0));
      }
      return format(item.purchasePriceGrosze);
    case "valuation": {
      const value = grouped && group
        ? group.members.reduce((sum, row) => sum + row.marketValueGrosze, 0)
        : item.marketValueGrosze;
      return value > 0 ? format(value) : "—";
    }
    case "photos":
      return (
        <span
          className="flex items-center gap-2"
          onClick={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <StockPhotoThumb
            inventoryItemId={item.id}
            productSku={item.productSku}
            productImagePath={item.productImagePath}
            photoCount={item.photoCount}
            displayPhotoId={item.displayPhotoId}
            onZoom={onZoom}
          />
          {item.photoCount + (item.productImagePath ? 1 : 0)}
        </span>
      );
    default:
      return "—";
  }
}
