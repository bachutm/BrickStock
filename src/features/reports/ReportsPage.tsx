import { useCallback, useEffect, useState } from "react";
import { SortTh, useClientSort } from "../../components/SortTh";
import type { ReactNode } from "react";
import { errorMessage } from "../../lib/api";
import { useDataReload } from "../../lib/dataEvents";
import { locationLabel } from "../../lib/locationLabel";
import { listLocations } from "../../lib/locationsApi";
import { useMoney } from "../../lib/CurrencyProvider";
import { BarChart } from "../../components/BarChart";
import { StatusOk } from "../../components/StatusOk";
import { CustomerChartList } from "../../components/CustomerChartList";
import { PieChart } from "../../components/PieChart";
import { FinanceStats } from "../../components/FinanceStats";
import {
  fetchCustomerChart,
  fetchFinancialReport,
  fetchWarehouseReports,
  type CustomerChart,
  type ReportPriceSource,
} from "../../lib/reportsApi";
import { getStocktake, listStocktakes, type StocktakeDetail, type StocktakeSummary } from "../../lib/stocktakeApi";
import { getSalesChannels } from "../../lib/settingsApi";
import { printStocktake, stocktakeDocumentHtml } from "../stocktake/printStocktake";
import { PaperPreview } from "../../components/PaperPreview";
import { InfoHover } from "../../components/InfoHover";
import { PinnedSelect } from "../../components/PinnedSelect";
import { useI18n } from "../../i18n";
import type { Location } from "../../types/location";
import type { ChannelStat, FinancialReport, WarehouseReportRow } from "../../types/reports";

export function ReportsPage() {
  const { t } = useI18n();
  const { format } = useMoney();
  const [locations, setLocations] = useState<Location[]>([]);
  const [locationId, setLocationId] = useState("");
  const [priceSource, setPriceSource] = useState<ReportPriceSource>("stored");
  const [report, setReport] = useState<FinancialReport | null>(null);
  const [rows, setRows] = useState<WarehouseReportRow[]>([]);
  const [customers, setCustomers] = useState<CustomerChart[]>([]);
  const [tab, setTab] = useState<"finance" | "stocktake">("finance");
  const [stocktakes, setStocktakes] = useState<StocktakeSummary[]>([]);
  const [channelNames, setChannelNames] = useState<string[]>([]);
  const [stocktakeDoc, setStocktakeDoc] = useState<StocktakeDetail | null>(null);
  const warehouseSort = useClientSort<WarehouseReportRow>();
  const channelSort = useClientSort<ChannelStat>();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const selected = locationId ? Number(locationId) : null;
      const [locationRows, financial, warehouseRows, customerRows, stocktakeRows, channels] = await Promise.all([
        listLocations(),
        fetchFinancialReport(selected, priceSource),
        fetchWarehouseReports(priceSource),
        fetchCustomerChart(),
        listStocktakes(),
        getSalesChannels().catch(() => ({ decided: false, channels: [], rejected: [] })),
      ]);
      setLocations(locationRows);
      setReport(financial);
      setRows(warehouseRows);
      setCustomers(customerRows);
      setStocktakes(stocktakeRows.filter((row) => row.status === "approved"));
      setChannelNames(channels.channels);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [locationId, priceSource]);

  useEffect(() => {
    void load();
  }, [load]);
  useDataReload(load);

  if (loading && !report) {
    return <p className="app-muted text-sm">{t("common.reportLoading")}</p>;
  }
  if (error && !report) {
    return <StatusOk tone="error" text={error} onClose={() => setError(null)} />;
  }
  if (!report) {
    return <p className="app-muted text-sm">{t("common.empty")}</p>;
  }

  const warehouseRows = rows.filter((row) => row.locationId !== -1);
  const wantedRow = rows.find((row) => row.locationId === -1) ?? null;
  const channelRows = mergeChannelRows(report.byChannel, channelNames);

  const cards: Array<{
    key: string;
    group: "stock" | "sales";
    label: string;
    value: string;
    hint: string;
    icon: ReactNode;
    info: string;
  }> = [
    {
      key: "purchase_value",
      group: "stock",
      label: t("dash.purchaseValue"),
      value: format(report.stockPurchaseValueGrosze),
      hint: t("reports.hintInStock"),
      icon: <IconWallet />,
      info: t("reports.purchaseValueHint"),
    },
    {
      key: "market_value",
      group: "stock",
      label: t("dash.marketValue"),
      value: format(report.stockMarketValueGrosze),
      hint: t("reports.hintMarket"),
      icon: <IconSpark />,
      info: t("reports.marketValueHint"),
    },
    {
      key: "unrealized",
      group: "stock",
      label: t("dash.unrealized"),
      value: format(report.unrealizedSpreadGrosze),
      hint: t("reports.hintSpread"),
      icon: <IconArrowUpRight />,
      info: t("dash.unrealizedInfo"),
    },
    {
      key: "items",
      group: "stock",
      label: t("field.items"),
      value: `${report.inWarehouseCount} / ${report.soldCount}`,
      hint: t("reports.hintStockSold"),
      icon: <IconWarehouseMini />,
      info: t("reports.itemsHint"),
    },
    {
      key: "revenue",
      group: "sales",
      label: t("common.revenue"),
      value: format(report.salesRevenueGrosze),
      hint: t("reports.pcs", { count: report.salesCount }),
      icon: <IconBag />,
      info: t("reports.revenueHint"),
    },
    {
      key: "sale_costs",
      group: "sales",
      label: t("reports.saleCosts"),
      value: format(
        report.salesCommissionGrosze +
          report.salesShippingGrosze +
          report.salesPackagingGrosze +
          report.salesOtherGrosze,
      ),
      hint: t("reports.saleCostsHint", {
        commission: format(report.salesCommissionGrosze),
        shipping: format(report.salesShippingGrosze),
        packaging: format(report.salesPackagingGrosze),
        other: format(report.salesOtherGrosze),
      }),
      icon: <IconBag />,
      info: t("reports.saleCostsInfo"),
    },
    {
      key: "realized",
      group: "sales",
      label: t("dash.realized"),
      value: format(report.realizedProfitGrosze),
      hint: t("reports.hintClosed"),
      icon: <IconCheckCircle />,
      info: t("dash.realizedInfo"),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={tab === "finance" ? "app-btn app-btn-primary" : "app-btn app-btn-secondary"}
          onClick={() => setTab("finance")}
        >
          {t("reports.tabFinance")}
        </button>
        <button
          type="button"
          className={tab === "stocktake" ? "app-btn app-btn-primary" : "app-btn app-btn-secondary"}
          onClick={() => setTab("stocktake")}
        >
          {t("reports.tabStocktake")}
        </button>
      </div>
      {tab === "stocktake" ? (
        <div className="flex flex-col gap-4">
          <div className="app-table-wrap">
            <table className="app-table">
              <thead>
                <tr>
                  <th>{t("stocktake.doc")}</th>
                  <th>{t("field.warehouse")}</th>
                  <th>
                    <span className="inline-flex items-center gap-1">
                      {t("stocktake.missing")}
                      <InfoHover text={t("stocktake.missingHint")} />
                    </span>
                  </th>
                  <th>
                    <span className="inline-flex items-center gap-1">
                      {t("stocktake.surplus")}
                      <InfoHover text={t("stocktake.surplusHint")} />
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {stocktakes.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="app-muted">
                      {t("stocktake.empty")}
                    </td>
                  </tr>
                ) : (
                  stocktakes.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <button
                          type="button"
                          className="text-[var(--accent)] hover:underline"
                          onClick={() =>
                            void getStocktake(row.id)
                              .then(setStocktakeDoc)
                              .catch((err) => setError(errorMessage(err)))
                          }
                        >
                          {row.docNumber ?? row.name}
                        </button>
                        <button
                          type="button"
                          className="ml-3 text-[var(--accent)] hover:underline"
                          onClick={() =>
                            void getStocktake(row.id)
                              .then(setStocktakeDoc)
                              .catch((err) => setError(errorMessage(err)))
                          }
                        >
                          {t("docs.preview")}
                        </button>
                      </td>
                      <td>
                        {locations.find((location) => location.id === row.locationId)
                          ? locationLabel(locations.find((location) => location.id === row.locationId)!)
                          : "—"}
                      </td>
                      <td>{row.missing}</td>
                      <td>{row.surplus}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {stocktakeDoc ? (
            <PaperPreview
              title={stocktakeDoc.summary.docNumber ?? stocktakeDoc.summary.name}
              html={stocktakeDocumentHtml(
                stocktakeDoc,
                t,
                format,
                stocktakeDoc.summary.locationId != null
                  ? locationLabel(
                      locations.find((location) => location.id === stocktakeDoc.summary.locationId) ?? {
                        name: "—",
                      },
                    )
                  : "—",
              )}
              printLabel={t("docs.print")}
              onPrint={() =>
                printStocktake(
                  stocktakeDoc,
                  t,
                  format,
                  stocktakeDoc.summary.locationId != null
                    ? locationLabel(
                        locations.find((location) => location.id === stocktakeDoc.summary.locationId) ?? {
                          name: "—",
                        },
                      )
                    : "—",
                )
              }
              onClose={() => setStocktakeDoc(null)}
            />
          ) : null}
        </div>
      ) : (
      <>
      <div className="flex flex-wrap items-center gap-3">
        <PinnedSelect
          label={t("field.warehouse")}
          value={locationId}
          onChange={setLocationId}
          options={[
            { value: "", label: t("locations.allWarehouses") },
            { value: "-1", label: t("reports.wantedWarehouse") },
            ...locations.map((location) => ({
              value: String(location.id),
              label: locationLabel(location),
            })),
          ]}
        />
        <InfoHover text={t("reports.warehouseFilterHint")} />
        <PinnedSelect
          label={t("reports.priceSource")}
          value={priceSource}
          onChange={(value) => setPriceSource(value as ReportPriceSource)}
          options={[
            { value: "stored", label: t("reports.priceStored") },
            { value: "bricklink", label: t("reports.priceBl") },
            { value: "brickowl", label: t("reports.priceBo") },
          ]}
        />
        <InfoHover text={t("reports.priceSourceHint")} />
      </div>

      <StatusOk tone="error" text={error} onClose={() => setError(null)} />

      {(["stock", "sales"] as const).map((group) => (
        <section key={group} className="flex flex-col gap-3">
          <h3 className="font-medium">
            {group === "stock" ? t("reports.sectionStock") : t("reports.sectionSales")}
          </h3>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {cards
              .filter((card) => card.group === group)
              .map((card) => (
                <article key={card.key} className="app-card p-4">
                  <div className="flex items-center gap-2">
                    <span className="text-[var(--accent)]">{card.icon}</span>
                    <p className="app-muted text-sm">{card.label}</p>
                    <InfoHover text={card.info} />
                  </div>
                  <p className="mt-2 text-2xl font-semibold tracking-tight">{card.value}</p>
                  <p className="app-muted mt-1 text-xs">{card.hint}</p>
                </article>
              ))}
          </div>
        </section>
      ))}

      <div className="grid gap-3 xl:grid-cols-3">
        <FinanceStats />
        <section className="app-card p-4">
          <h3 className="mb-3 font-medium">{t("charts.byCustomer")}</h3>
          <CustomerChartList rows={customers} />
        </section>
        <section className="app-card p-4">
          <h3 className="mb-3 font-medium">{t("reports.customerRevenue")}</h3>
          <p className="app-muted mb-1 text-xs">{t("charts.revenue")}</p>
          <BarChart
            rows={customers.map((row) => ({ label: row.name, value: row.revenueGrosze }))}
            format={format}
          />
        </section>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <section className="app-card p-4">
          <h3 className="mb-3 font-medium">{t("charts.byWarehouse")}</h3>
          <PieChart
            rows={warehouseRows.map((row) => ({
              label: row.locationName,
              value: row.stockPurchaseValueGrosze,
            }))}
            format={format}
          />
        </section>
        <section className="app-card p-4">
          <h3 className="mb-3 font-medium">{t("charts.byChannel")}</h3>
          <PieChart
            rows={channelRows.map((row) => ({
              label: row.channel,
              value: row.revenueGrosze,
            }))}
            format={format}
          />
        </section>
      </div>

      <section className="app-table-wrap">
        <h3 className="border-b border-[var(--border)] bg-[var(--surface)] px-4 py-3 font-medium">
          {t("reports.byWarehouse")}
        </h3>
        <table className="app-table">
          <thead>
            <tr>
              {(
                [
                  ["name", t("field.warehouse")],
                  ["in", t("reports.inWarehouse")],
                  ["sold", t("dash.sold")],
                  ["purchase", t("dash.purchaseValue")],
                  ["market", t("dash.marketValue")],
                  ["potential", t("field.potential")],
                  ["revenue", t("common.revenue")],
                  ["realized", t("dash.realized")],
                ] as const
              ).map(([key, label]) => (
                <SortTh
                  key={key}
                  label={label}
                  hint={t("field.sortHint")}
                  info={
                    key === "potential"
                      ? t("dash.unrealizedInfo")
                      : key === "realized"
                        ? t("dash.realizedInfo")
                        : undefined
                  }
                  active={warehouseSort.spec?.key === key}
                  onClick={() => warehouseSort.toggle(key)}
                />
              ))}
            </tr>
          </thead>
          <tbody>
            {warehouseRows.length === 0 ? (
              <tr>
                <td colSpan={8} className="app-muted">
                  {t("common.empty")}
                </td>
              </tr>
            ) : (
              warehouseSort
                .apply(warehouseRows, (row, key) =>
                  key === "in"
                    ? row.inWarehouseCount
                    : key === "sold"
                      ? row.soldCount
                      : key === "purchase"
                        ? row.stockPurchaseValueGrosze
                        : key === "market"
                          ? row.stockMarketValueGrosze
                          : key === "potential"
                            ? row.unrealizedSpreadGrosze
                            : key === "revenue"
                              ? row.salesRevenueGrosze
                              : key === "realized"
                                ? row.realizedProfitGrosze
                                : row.locationName,
                )
                .map((row) => (
                <tr key={row.locationId ?? "none"}>
                  <td className="font-medium">
                    {row.locationId === -1
                      ? t("reports.wantedWarehouse")
                      : row.locationName}
                  </td>
                  <td>{row.inWarehouseCount}</td>
                  <td>{row.soldCount}</td>
                  <td>{format(row.stockPurchaseValueGrosze)}</td>
                  <td>{format(row.stockMarketValueGrosze)}</td>
                  <td>{format(row.unrealizedSpreadGrosze)}</td>
                  <td>{format(row.salesRevenueGrosze)}</td>
                  <td
                    style={{
                      color: row.realizedProfitGrosze >= 0 ? "#30d158" : "var(--danger)",
                    }}
                  >
                    {format(row.realizedProfitGrosze)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <section className="app-table-wrap">
        <h3 className="border-b border-[var(--border)] bg-[var(--surface)] px-4 py-3 font-medium">
          {t("reports.wantedSection")}
        </h3>
        <table className="app-table">
          <thead>
            <tr>
              <th>
                <span className="inline-flex items-center gap-1">
                  {t("reports.wantedItems")}
                  <InfoHover text={t("reports.wantedItemsHint")} />
                </span>
              </th>
              <th>
                <span className="inline-flex items-center gap-1">
                  {t("reports.wantedTargetSum")}
                  <InfoHover text={t("reports.wantedTargetHint")} />
                </span>
              </th>
              <th>
                <span className="inline-flex items-center gap-1">
                  {t("reports.wantedBlSum")}
                  <InfoHover text={t("reports.wantedBlHint")} />
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{wantedRow?.inWarehouseCount ?? 0}</td>
              <td>
                {format(wantedRow?.stockPurchaseValueGrosze ?? 0)}
              </td>
              <td>
                {format(wantedRow?.stockMarketValueGrosze ?? 0)}
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      <section className="app-table-wrap">
        <h3 className="flex items-center gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-3 font-medium">
          {t("reports.byChannel")}
          {report.locationId === -1
            ? ` · ${t("reports.wantedWarehouse")}`
            : report.locationName
              ? ` · ${report.locationName}`
              : ""}
          <InfoHover text={t("reports.byChannelInfo")} />
        </h3>
        <table className="app-table">
          <thead>
            <tr>
              {(
                [
                  ["channel", t("field.channel")],
                  ["count", t("common.count")],
                  ["revenue", t("common.revenue")],
                  ["result", t("common.result")],
                ] as const
              ).map(([key, label]) => (
                <SortTh
                  key={key}
                  label={label}
                  hint={t("field.sortHint")}
                  info={key === "result" ? t("reports.byChannelInfo") : undefined}
                  active={channelSort.spec?.key === key}
                  onClick={() => channelSort.toggle(key)}
                />
              ))}
            </tr>
          </thead>
          <tbody>
            {channelRows.length === 0 ? (
              <tr>
                <td colSpan={4} className="app-muted">
                  {report.locationId === -1
                    ? t("reports.wantedNoSales")
                    : t("reports.noChannelSales")}
                </td>
              </tr>
            ) : (
              channelSort
                .apply(channelRows, (row, key) =>
                  key === "count"
                    ? row.salesCount
                    : key === "revenue"
                      ? row.revenueGrosze
                      : key === "result"
                        ? row.resultGrosze
                        : row.channel,
                )
                .map((row) => (
                <tr key={row.channel}>
                  <td>{row.channel}</td>
                  <td>{row.salesCount}</td>
                  <td>{format(row.revenueGrosze)}</td>
                  <td
                    style={{
                      color: row.resultGrosze >= 0 ? "#30d158" : "var(--danger)",
                    }}
                  >
                    {format(row.resultGrosze)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
      </>
      )}
    </div>
  );
}

function mergeChannelRows(rows: ChannelStat[], names: string[]): ChannelStat[] {
  const seen = new Set(rows.map((row) => row.channel.toLowerCase()));
  const out = [...rows];
  for (const name of names) {
    if (!seen.has(name.toLowerCase())) {
      out.push({ channel: name, salesCount: 0, revenueGrosze: 0, resultGrosze: 0 });
    }
  }
  return out;
}

function IconWallet() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
    >
      <path d="M17 9V4H3v16h18V9H17Z" />
      <path d="M20 9H17a2 2 0 0 0 0 4h3V9Z" />
      <path d="M7 16h6" />
    </svg>
  );
}

function IconSpark() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
    >
      <path d="M12 2l1.5 7L21 12l-7.5 3L12 22l-1.5-7L3 12l7.5-3L12 2Z" />
      <path d="M4 20l2-2" />
    </svg>
  );
}

function IconArrowUpRight() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
    >
      <path d="M7 17L17 7" />
      <path d="M7 7h10v10" />
    </svg>
  );
}

function IconCheckCircle() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 12.5 10.7 14.7 15.5 9.9" />
    </svg>
  );
}

function IconBag() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
    >
      <path d="M6 7h12l1 14H5L6 7Z" />
      <path d="M9 7a3 3 0 0 1 6 0" />
    </svg>
  );
}

function IconWarehouseMini() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
    >
      <path d="M3 10.5 12 4l9 6.5V20a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-9.5Z" />
      <path d="M9 21v-7h6v7" />
    </svg>
  );
}
