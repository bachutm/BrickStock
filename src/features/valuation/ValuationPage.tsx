import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { FilterToolbar } from "../../components/FilterToolbar";
import { PageBar } from "../../components/PageBar";
import { StatusOk } from "../../components/StatusOk";
import { InfoHover } from "../../components/InfoHover";
import { PriceStamp } from "../../components/PriceStamp";
import { NameWarehouseLink } from "../../components/NameWarehouseLink";
import { SkuLink } from "../../components/SkuLink";
import { loadPriceStamps } from "../../lib/priceFetchStamp";
import { pageSlice } from "../../lib/useFitPage";
import { type MessageKey, useI18n } from "../../i18n";
import { ItemDetailModal } from "../stock/ItemDetailModal";
import { itemDetailSlot } from "../../lib/modalSlot";
import { errorMessage } from "../../lib/api";
import { useDataReload } from "../../lib/dataEvents";
import { listInventory } from "../../lib/inventoryApi";
import { locationLabel } from "../../lib/locationLabel";
import { listLocations } from "../../lib/locationsApi";
import { useMoney } from "../../lib/CurrencyProvider";
import { MONEY_INPUT_MAX_LEN, limitMoneyDraft } from "../../lib/money";
import { updateMarketValue } from "../../lib/reportsApi";
import { enqueueFetchBatch } from "../../lib/fetchQueue";
import {
  connectedAccountsStatus,
  refreshInventoryPrices,
  refreshInventoryPricesBrickowl,
  type ConnectedAccountsStatus,
} from "../../lib/settingsApi";
import {
  builtinProductTypeOptions,
  listCustomProductTypes,
} from "../../lib/productTypes";
import { betterProfitSource, type InventoryItem } from "../../types/inventory";
import type { Location } from "../../types/location";

export function ValuationPage() {
  const { t } = useI18n();
  const { format, parse } = useMoney();
  const [locations, setLocations] = useState<Location[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [query, setQuery] = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [productTypeFilter, setProductTypeFilter] = useState("");
  const [conditionFilter, setConditionFilter] = useState("");
  const [typeOptions, setTypeOptions] = useState<
    Array<{ value: string; label: string }>
  >(() =>
    builtinProductTypeOptions().map((opt) => ({
      value: opt.value,
      label: opt.labelKey ? t(opt.labelKey) : opt.value,
    })),
  );
  const [selected, setSelected] = useState<InventoryItem | null>(null);
  const closeSelected = useRef(() => setSelected(null));
  closeSelected.current = () => setSelected(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [fetchingBl, setFetchingBl] = useState(false);
  const [fetchingBo, setFetchingBo] = useState(false);
  const [accounts, setAccounts] = useState<ConnectedAccountsStatus | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [locationRows, rows, accountStatus] = await Promise.all([
        listLocations(),
        listInventory({
          status: "IN_STOCK",
          query,
          locationId: locationFilter ? Number(locationFilter) : null,
          productType: productTypeFilter,
          conditionLabel: conditionFilter,
          sortBy: "instance_number",
        }),
        connectedAccountsStatus(),
      ]);
      setLocations(locationRows);
      setItems(rows);
      setAccounts(accountStatus);
      const next: Record<number, string> = {};
      for (const item of rows) {
        next[item.id] =
          item.marketValueGrosze > 0
            ? (item.marketValueGrosze / 100).toFixed(2).replace(".", ",")
            : "";
      }
      setDrafts(next);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [query, locationFilter, productTypeFilter, conditionFilter]);

  useEffect(() => {
    return () => itemDetailSlot.release(closeSelected.current);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useDataReload(load);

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
        label: t("field.type"),
        value: productTypeFilter,
        onChange: setProductTypeFilter,
        options: [
          { value: "", label: t("type.all") },
          ...typeOptions,
        ],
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
    ],
    [t, locations, locationFilter, productTypeFilter, conditionFilter, typeOptions],
  );

  async function onFetchBl() {
    if (!accounts?.bricklink.connected) {
      setError(t("err.notConnected", { name: "BrickLink" }));
      return;
    }
    setFetchingBl(true);
    try {
      let result = { updated: 0, failed: 0 };
      const batch = await enqueueFetchBatch([
        {
          kind: "prices",
          label: "BrickLink",
          run: async () => {
            result = await refreshInventoryPrices();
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
      setError(null);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setFetchingBl(false);
    }
  }

  async function onFetchBo() {
    if (!accounts?.brickowl.connected) {
      setError(t("err.notConnected", { name: "BrickOwl" }));
      return;
    }
    setFetchingBo(true);
    try {
      let result = { updated: 0, failed: 0 };
      const batch = await enqueueFetchBatch([
        {
          kind: "prices",
          label: "BrickOwl",
          run: async () => {
            result = await refreshInventoryPricesBrickowl();
          },
        },
      ]);
      if (batch !== "ran") {
        setMessage(batch === "queued" ? t("api.capQueued") : null);
        return;
      }
      setMessage(
        t("valuation.fetchBoOk", { updated: result.updated, failed: result.failed }),
      );
      setError(null);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setFetchingBo(false);
    }
  }

  const pricedItems = items.filter((item) => item.marketValueGrosze > 0);
  const plainItems = items.filter((item) => item.marketValueGrosze <= 0);
  const groupPageSize = 8;
  const groupResetKey = `${query}|${locationFilter}|${productTypeFilter}|${conditionFilter}`;

  async function save(item: InventoryItem) {
    const raw = drafts[item.id] ?? "";
    const parsed = parse(raw);
    if (typeof parsed === "string") {
      setError(t(parsed as MessageKey));
      return;
    }
    setSavingId(item.id);
    try {
      await updateMarketValue({
        inventoryItemId: item.id,
        marketValueGrosze: parsed,
        note: "wycena rynkowa",
      });
      setMessage(
        t("msg.valuationSaved", { id: item.instanceNumber, price: format(parsed) }),
      );
      setError(null);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-5">
      <StatusOk tone="error" text={error} onClose={() => setError(null)} />
      <StatusOk text={message} onClose={() => setMessage(null)} />

      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[16rem] flex-1">
          <FilterToolbar
            query={query}
            onQueryChange={setQuery}
            searchPlaceholder={t("filter.searchPlaceholder")}
            filters={filters}
            leading={<InfoHover text={t("valuation.intro")} />}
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
            disabled={fetchingBl || fetchingBo || !accounts?.bricklink.connected}
            onClick={() => void onFetchBl()}
          >
            {t("valuation.fetchBl")}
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
            disabled={fetchingBl || fetchingBo || !accounts?.brickowl.connected}
            onClick={() => void onFetchBo()}
          >
            {t("valuation.fetchBo")}
          </button>
        </div>
        <PriceStamp stamps={loadPriceStamps("inventory")} />
      </div>

      {loading ? (
        <p className="app-muted">{t("common.loading")}</p>
      ) : (
        <div className="flex flex-col gap-3">
          <ValuationGroup
            title={`${t("valuation.withPrice")} (${pricedItems.length})`}
            rows={pricedItems}
            empty={pricedItems.length === 0}
            startOpen={false}
            drafts={drafts}
            setDrafts={setDrafts}
            savingId={savingId}
            onSave={save}
            onSelect={(item) => {
              itemDetailSlot.take(closeSelected.current);
              setSelected(item);
            }}
            pageSize={groupPageSize}
            resetKey={groupResetKey}
          />
          <ValuationGroup
            title={`${t("valuation.withoutPrice")} (${plainItems.length})`}
            rows={plainItems}
            empty={plainItems.length === 0}
            drafts={drafts}
            setDrafts={setDrafts}
            savingId={savingId}
            onSave={save}
            onSelect={(item) => {
              itemDetailSlot.take(closeSelected.current);
              setSelected(item);
            }}
            pageSize={groupPageSize}
            resetKey={groupResetKey}
          />
        </div>
      )}

      {selected ? (
        <ItemDetailModal
          item={selected}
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
    </div>
  );
}

type ValSort = "instance" | "sku" | "name" | "warehouse" | "purchase" | "valuation" | "diff";

type GroupProps = {
  title: string;
  rows: InventoryItem[];
  empty: boolean;
  drafts: Record<number, string>;
  setDrafts: Dispatch<SetStateAction<Record<number, string>>>;
  savingId: number | null;
  onSave: (item: InventoryItem) => void;
  onSelect: (item: InventoryItem) => void;
  pageSize: number;
  resetKey: string;
  startOpen?: boolean;
};

function ValuationGroup({
  title,
  rows,
  empty,
  drafts,
  setDrafts,
  savingId,
  onSave,
  onSelect,
  pageSize,
  resetKey,
  startOpen = true,
}: GroupProps) {
  const { t } = useI18n();
  const { format, parse, field } = useMoney();
  const [page, setPage] = useState(0);
  const [sortKey, setSortKey] = useState<ValSort>("instance");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const sorted = useMemo(() => {
    const dir = sortDir === "asc" ? 1 : -1;
    const marketOf = (item: InventoryItem) => {
      const draft = drafts[item.id] ?? "";
      const parsed = parse(draft.trim() || "0");
      return typeof parsed === "number" ? parsed : item.marketValueGrosze;
    };
    const valueOf = (item: InventoryItem): string | number => {
      switch (sortKey) {
        case "sku":
          return item.productSku;
        case "name":
          return item.productName;
        case "warehouse":
          return item.locationName ?? "";
        case "purchase":
          return item.purchasePriceGrosze;
        case "valuation":
          return marketOf(item);
        case "diff":
          return marketOf(item) - item.purchasePriceGrosze;
        default:
          return item.instanceNumber;
      }
    };
    return [...rows].sort((a, b) => {
      const av = valueOf(a);
      const bv = valueOf(b);
      if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
      return String(av).localeCompare(String(bv), undefined, { numeric: true }) * dir;
    });
  }, [rows, sortKey, sortDir, drafts, parse]);
  const paged = pageSlice(sorted, page, pageSize);

  useEffect(() => {
    setPage(0);
  }, [resetKey, pageSize, rows.length]);

  useEffect(() => {
    if (page !== paged.page) setPage(paged.page);
  }, [page, paged.page]);

  return (
    <details open={startOpen} className="app-card overflow-hidden">
      <summary className="cursor-pointer px-4 py-3 text-base font-medium">{title}</summary>
      <div className="flex flex-col gap-3 border-t border-[var(--border)] p-3">
        <div className="app-table-wrap">
          <table className="app-table">
            <thead>
              <tr>
                {(
                  [
                    ["instance", t("field.instance")],
                    ["sku", t("field.sku")],
                    ["name", t("field.name")],
                    ["warehouse", t("field.warehouse")],
                    ["purchase", t("field.purchaseCost")],
                    ["valuation", field("field.valuationPln")],
                    ["diff", t("field.diff")],
                  ] as const
                ).map(([key, label]) => (
                  <th key={key}>
                    <button
                      type="button"
                      className={`app-th-sort${sortKey === key ? " is-active" : ""}`}
                      onClick={() => {
                        if (sortKey === key) {
                          setSortDir((dir) => (dir === "asc" ? "desc" : "asc"));
                        } else {
                          setSortKey(key);
                          setSortDir("asc");
                        }
                      }}
                    >
                      {label}
                      {sortKey === key ? (sortDir === "asc" ? " ↑" : " ↓") : ""}
                    </button>
                  </th>
                ))}
                <th>{t("field.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {empty ? (
                <tr>
                  <td colSpan={8} className="app-muted">
                    {t("common.empty")}
                  </td>
                </tr>
              ) : (
                paged.rows.map((item) => {
                  const draft = drafts[item.id] ?? "";
                  const parsed = parse(draft.trim() || "0");
                  const market = typeof parsed === "number" ? parsed : item.marketValueGrosze;
                  const hasMarket = market > 0;
                  const diff = market - item.purchasePriceGrosze;
                  const best = betterProfitSource(
                    item.purchasePriceGrosze,
                    item.blValueGrosze,
                    item.boValueGrosze,
                  );
                  return (
                    <tr
                      key={item.id}
                      className="cursor-pointer hover:bg-[var(--surface-2)]"
                      onClick={() => onSelect(item)}
                    >
                      <td className="font-medium">{item.instanceNumber}</td>
                      <td
                        onClick={(event) => event.stopPropagation()}
                        onMouseDown={(event) => event.stopPropagation()}
                      >
                        <SkuLink sku={item.productSku} productType={item.productType} />
                      </td>
                      <td
                        onClick={(event) => event.stopPropagation()}
                        onMouseDown={(event) => event.stopPropagation()}
                      >
                        <NameWarehouseLink inventoryItemId={item.id} sku={item.productSku}>
                          {item.productName}
                        </NameWarehouseLink>
                        {(item.blValueGrosze ?? 0) > 0 || (item.boValueGrosze ?? 0) > 0 ? (
                          <div className="app-muted mt-1 text-xs">
                            {(item.blValueGrosze ?? 0) > 0 ? (
                              <>
                                {t("reports.priceBl")} {t("price.avg")} {format(item.blValueGrosze ?? 0)}
                                {(item.blMinValueGrosze ?? 0) > 0
                                  ? ` · ${t("price.minOffer")} ${format(item.blMinValueGrosze ?? 0)}`
                                  : ""}
                                {best === "bl" ? (
                                  <span className="app-tag-ok">{t("valuation.betterProfit")}</span>
                                ) : null}
                              </>
                            ) : null}
                            {(item.blValueGrosze ?? 0) > 0 && (item.boValueGrosze ?? 0) > 0
                              ? " · "
                              : null}
                            {(item.boValueGrosze ?? 0) > 0 ? (
                              <>
                                {t("reports.priceBo")} {t("price.avg")} {format(item.boValueGrosze ?? 0)}
                                {(item.boMinValueGrosze ?? 0) > 0
                                  ? ` · ${t("price.minOffer")} ${format(item.boMinValueGrosze ?? 0)}`
                                  : ""}
                                {best === "bo" ? (
                                  <span className="app-tag-ok">{t("valuation.betterProfit")}</span>
                                ) : null}
                              </>
                            ) : null}
                          </div>
                        ) : null}
                      </td>
                      <td>{item.locationName ?? "—"}</td>
                      <td>{format(item.purchasePriceGrosze)}</td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <input
                          className="app-input w-36"
                          maxLength={MONEY_INPUT_MAX_LEN}
                          value={draft}
                          onChange={(e) =>
                            setDrafts((current) => ({
                              ...current,
                              [item.id]: limitMoneyDraft(e.target.value),
                            }))
                          }
                        />
                      </td>
                      <td style={{ color: !hasMarket ? undefined : diff >= 0 ? "#30d158" : "var(--danger)" }}>
                        {hasMarket ? format(diff) : "—"}
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="text-[var(--accent)] hover:underline disabled:opacity-50"
                          disabled={savingId === item.id}
                          onClick={() => void onSave(item)}
                        >
                          {t("common.save")}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <PageBar page={paged.page} pages={paged.pages} total={rows.length} onPage={setPage} />
      </div>
    </details>
  );
}
