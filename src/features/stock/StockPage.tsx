import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ColumnPicker } from "../../components/ColumnPicker";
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
import { InstanceAppLink } from "../../components/InstanceAppLink";
import { NameWarehouseLink } from "../../components/NameWarehouseLink";
import { SkuLink } from "../../components/SkuLink";
import { errorMessage } from "../../lib/api";
import { notifyDataChanged, useDataReload } from "../../lib/dataEvents";
import { listInventory } from "../../lib/inventoryApi";
import { enqueueFetchBatch } from "../../lib/fetchQueue";
import { fetchCatalogPhotosForSkus, fetchImportMinifigSkus } from "../../lib/settingsApi";
import { locationLabel } from "../../lib/locationLabel";
import { listLocations } from "../../lib/locationsApi";
import { useMoney } from "../../lib/CurrencyProvider";
import type { InventoryItem, InventoryStatus } from "../../types/inventory";
import { statusLabelKey } from "../../types/inventory";
import type { Location } from "../../types/location";
import { conditionStatusKey } from "../../lib/condition";
import { customProductTypeName, productTypeLabelKey } from "../../types/product";
import {
  builtinProductTypeOptions,
  listCustomProductTypes,
} from "../../lib/productTypes";
import { pageSlice, useFitPage } from "../../lib/useFitPage";
import { StockPhotoThumb } from "../../components/StockPhotoThumb";
import { ItemDetailModal } from "./ItemDetailModal";

export function StockPage() {
  const { t } = useI18n();
  const { format } = useMoney();
  const [locations, setLocations] = useState<Location[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [query, setQuery] = useState("");
  const [queryDebounced, setQueryDebounced] = useState("");
  const [statusFilter, setStatusFilter] = useState<InventoryStatus | "">("");
  const [locationFilter, setLocationFilter] = useState("");
  const [productTypeFilter, setProductTypeFilter] = useState("");
  const [conditionFilter, setConditionFilter] = useState("");
  const [photosFilter, setPhotosFilter] = useState("");
  const [sortBy, setSortBy] = useState("instance_number");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [selected, setSelected] = useState<InventoryItem | null>(null);
  const [zoomSrc, setZoomSrc] = useState<string | null>(null);
  const [columns, setColumns] = useState<StockColumnPrefs>(() => loadStockColumns());
  const promoView = locations.some(
    (row) => row.kind === "PROMO" && String(row.id) === locationFilter,
  );
  const colOrder = promoView
    ? (["photos", "sku", "name", "type", "purchase"] as StockColumn[])
    : orderedVisibleStockColumns(columns);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchingPhotos, setFetchingPhotos] = useState(false);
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
      const [locationRows, inventoryRows] = await Promise.all([
        listLocations(),
        listInventory({
          query: queryDebounced,
          status: statusFilter,
          locationId: locationFilter ? Number(locationFilter) : null,
          productType: productTypeFilter,
          conditionLabel: conditionFilter,
          hasPhotos,
          sortBy,
          sortDir,
        }),
      ]);
      setLocations(locationRows);
      setItems(inventoryRows);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [
    queryDebounced,
    statusFilter,
    locationFilter,
    productTypeFilter,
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
    void load();
  }, [load]);
  useDataReload(load);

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
        id: "status",
        pinned: true,
        label: t("field.status"),
        value: statusFilter,
        onChange: (value: string) => setStatusFilter(value as InventoryStatus | ""),
        options: [
          { value: "", label: `${t("common.all")} ${t("field.status").toLowerCase()}` },
          { value: "IN_STOCK", label: t("reports.inWarehouse") },
          { value: "SOLD", label: t("dash.sold") },
          { value: "MISSING", label: t("status.missing") },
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
        id: "condition",
        pinned: true,
        label: t("field.condition"),
        value: conditionFilter,
        onChange: setConditionFilter,
        options: [
          { value: "", label: t("stock.allConditions") },
          { value: "New", label: t("status.new") },
          { value: "Used", label: t("status.used") },
          { value: "Sealed", label: t("status.sealed") },
          { value: "Complete", label: t("status.complete") },
          { value: "Incomplete", label: t("status.incomplete") },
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
      statusFilter,
      productTypeFilter,
      conditionFilter,
      photosFilter,
      sortBy,
      sortDir,
    ],
  );

  const paged = useMemo(
    () => pageSlice(items, page, pageSize),
    [items, page, pageSize],
  );

  async function onFetchSkuPhotos() {
    const skus = [...new Set(items.map((item) => item.productSku).filter(Boolean))];
    if (skus.length === 0) return;
    setFetchingPhotos(true);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    try {
      let n = 0;
      const batch = await enqueueFetchBatch([
        {
          kind: "photos",
          label: t("stock.fetchPhotos"),
          run: async () => {
            n = await fetchCatalogPhotosForSkus(skus);
          },
        },
      ]);
      if (batch !== "ran") {
        setMessage(batch === "queued" ? t("api.capQueued") : null);
        return;
      }
      setMessage(t("stock.fetchPhotosOk", { count: n }));
      setError(null);
      notifyDataChanged();
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setFetchingPhotos(false);
    }
  }

  async function onFetchMinifigSkus() {
    setFetchingPhotos(true);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    try {
      let n = 0;
      const batch = await enqueueFetchBatch([
        {
          kind: "sku",
          label: t("stock.fetchMinifigSku"),
          run: async () => {
            n = await fetchImportMinifigSkus(null);
          },
        },
      ]);
      if (batch !== "ran") {
        setMessage(batch === "queued" ? t("api.capQueued") : null);
        return;
      }
      setMessage(t("stock.fetchMinifigSkuOk", { count: n }));
      setError(null);
      notifyDataChanged();
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setFetchingPhotos(false);
    }
  }

  useEffect(() => {
    setPage(0);
  }, [query, statusFilter, locationFilter, productTypeFilter, conditionFilter, photosFilter, sortBy, sortDir]);

  useEffect(() => {
    if (page !== paged.page) setPage(paged.page);
  }, [page, paged.page]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-5">
      {error ? <p className="app-error">{error}</p> : null}
      <StatusOk text={message} onClose={() => setMessage(null)} />

      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[16rem] flex-1">
          <FilterToolbar
            query={query}
            onQueryChange={setQuery}
            searchPlaceholder={t("filter.searchPlaceholder")}
            filters={filters}
            leading={<InfoHover text={t("stock.hint")} />}
          />
        </div>
        <button
          type="button"
          className="app-btn app-btn-secondary"
          disabled={fetchingPhotos || items.length === 0}
          onClick={() => void onFetchSkuPhotos()}
        >
          {t("stock.fetchPhotos")}
        </button>
        <button
          type="button"
          className="app-btn app-btn-secondary"
          disabled={fetchingPhotos}
          onClick={() => void onFetchMinifigSkus()}
        >
          {t("stock.fetchMinifigSku")}
        </button>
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
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={colOrder.length} className="app-muted">
                  {t("common.empty")}
                </td>
              </tr>
            ) : (
              paged.rows.map((item) => (
                <tr
                  key={item.id}
                  className="cursor-pointer hover:bg-[var(--surface-2)]"
                  onClick={() => setSelected(item)}
                >
                  {colOrder.map((id) => (
                    <td key={id} className={id === "number" ? "font-medium" : undefined}>
                      {stockCell(id, item, t, format, setZoomSrc)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <PageBar page={paged.page} pages={paged.pages} total={items.length} onPage={setPage} />

      {selected ? (
        <ItemDetailModal
          item={selected}
          allowPhotos
          onClose={() => setSelected(null)}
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
  if (!label) return "—";
  const key = conditionStatusKey(label);
  if (key) return t(key);
  return label;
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
) {
  switch (id) {
    case "number":
      return (
        <span
          onClick={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <InstanceAppLink inventoryItemId={item.id}>{item.instanceNumber || "—"}</InstanceAppLink>
        </span>
      );
    case "sku":
      return (
        <span
          onClick={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <SkuLink sku={item.productSku} productType={item.productType} />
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
      return item.productSeries || "—";
    case "type": {
      const key = productTypeLabelKey(item.productType);
      if (key) return t(key);
      return customProductTypeName(item.productType) ?? item.productType;
    }
    case "condition":
      return conditionLabel(item.conditionLabel, t);
    case "warehouse":
      return item.locationName ?? "—";
    case "status":
      return t(statusLabelKey(item.status));
    case "purchase":
      return format(item.purchasePriceGrosze);
    case "valuation":
      return format(item.marketValueGrosze);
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
            onZoom={onZoom}
          />
          {item.photoCount + (item.productImagePath ? 1 : 0)}
        </span>
      );
    default:
      return "—";
  }
}
