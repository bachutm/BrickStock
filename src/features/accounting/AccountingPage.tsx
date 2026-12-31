import { open, save } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useMemo, useState } from "react";
import { InfoHover } from "../../components/InfoHover";
import { PinnedSelect } from "../../components/PinnedSelect";
import { NameWarehouseLink } from "../../components/NameWarehouseLink";
import { SkuLink } from "../../components/SkuLink";
import { FinanceStats } from "../../components/FinanceStats";
import { StatusOk } from "../../components/StatusOk";
import { useConfirm } from "../../components/ConfirmDialog";
import { useI18n, type MessageKey } from "../../i18n";
import { errorMessage } from "../../lib/api";
import { notifyDataChanged, useDataReload } from "../../lib/dataEvents";
import { useMoney } from "../../lib/CurrencyProvider";
import { compactDocLines } from "../../lib/docSkuList";
import { csvImportDocumentBody } from "../../lib/csvImportDoc";
import { catalogSrc } from "../../lib/catalogSrc";
import { getPurchase } from "../../lib/purchasesApi";
import { locationLabel } from "../../lib/locationLabel";
import { listLocations } from "../../lib/locationsApi";
import type { Location } from "../../types/location";
import { htmlDocument, printHtmlDocument } from "../../lib/printDoc";
import { openExternalUrl } from "../../lib/skuLinks";
import { PaperPreview } from "../../components/PaperPreview";
import { FilePreview } from "../../components/FilePreview";
import { MONEY_INPUT_MAX_LEN, limitMoneyDraft } from "../../lib/money";
import {
  COST_CATEGORIES,
  addAccountingDoc,
  createAccountingCost,
  deleteAccountingCost,
  deleteAccountingDoc,
  deleteAccountingPurchase,
  deleteAccountingPurchases,
  deleteAccountingPurchasesFiltered,
  exportPit36,
  fetchAccountingDashboard,
  fetchPit36,
  fetchTaxReport,
  addOtherIncome,
  setVatStatus,
  type TaxReport,
  fetchProfitability,
  fetchPlatformChannelSummary,
  getAccountingConfig,
  listAccountingCosts,
  listAccountingDocs,
  readAccountingDoc,
  type AccountingDocPreview,
  listAccountingPurchases,
  listAccountingSales,
  listActivityLimits,
  setAccountingConfig,
  simulateAccountingPrice,
  updateAccountingPurchase,
  updateAccountingSale,
  upsertActivityLimit,
  type AccountingConfig,
  type AccountingCostRow,
  type AccountingDashboard,
  type AccountingDocRow,
  type AccountingPurchaseRow,
  type AccountingDocLine,
  type AccountingSaleRow,
  type ActivityLimit,
  type Pit36Report,
  type PlatformChannelSummary,
  type ProfitabilityOpts,
  type ProfitabilityRow,
} from "../../lib/accountingApi";
import {
  getPlatformFees,
  setPlatformFees,
  type PlatformFee,
  type SellerKind,
} from "../../lib/settingsApi";

type Tab =
  | "dash"
  | "sales"
  | "purchases"
  | "costs"
  | "profit"
  | "platforms"
  | "limit"
  | "pit"
  | "tax"
  | "docs"
  | "settings";

type Period = "month" | "quarter" | "year" | "custom";

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function toGrosze(parse: (input: string) => number | string, value: string): number {
  const parsed = parse(value.trim() || "0");
  if (typeof parsed !== "number") {
    throw new Error(String(parsed));
  }
  return parsed;
}

function periodRange(kind: Period, customFrom: string, customTo: string): [string, string] {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  if (kind === "month") {
    const last = new Date(y, m + 1, 0).getDate();
    return [`${y}-${pad(m + 1)}-01`, `${y}-${pad(m + 1)}-${pad(last)}`];
  }
  if (kind === "quarter") {
    const startM = Math.floor(m / 3) * 3;
    const endM = startM + 2;
    const last = new Date(y, endM + 1, 0).getDate();
    return [`${y}-${pad(startM + 1)}-01`, `${y}-${pad(endM + 1)}-${pad(last)}`];
  }
  if (kind === "year") return [`${y}-01-01`, `${y}-12-31`];
  return [customFrom, customTo];
}

export function AccountingPage() {
  const { t } = useI18n();
  const { format, parse, field } = useMoney();
  const [tab, setTab] = useState<Tab>("dash");
  const [hideCeidg, setHideCeidg] = useState(false);
  const [hideAlert, setHideAlert] = useState(false);
  const [period, setPeriod] = useState<Period>("quarter");
  const [customFrom, setCustomFrom] = useState(() => `${new Date().getFullYear()}-01-01`);
  const [customTo, setCustomTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [from, to] = useMemo(
    () => periodRange(period, customFrom, customTo),
    [period, customFrom, customTo],
  );
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [csvDoc, setCsvDoc] = useState<{ title: string; html: string; body: string } | null>(null);
  const [tax, setTax] = useState<TaxReport | null>(null);
  const [otherIncome, setOtherIncome] = useState("0");
  const [dash, setDash] = useState<AccountingDashboard | null>(null);
  const [sales, setSales] = useState<AccountingSaleRow[]>([]);
  const [purchases, setPurchases] = useState<AccountingPurchaseRow[]>([]);
  const [pickedPurchases, setPickedPurchases] = useState<Set<number>>(() => new Set());
  const { confirm, dialog } = useConfirm();
  const [costs, setCosts] = useState<AccountingCostRow[]>([]);
  const [profit, setProfit] = useState<ProfitabilityRow[]>([]);
  const [limits, setLimits] = useState<ActivityLimit[]>([]);
  const [pit, setPit] = useState<Pit36Report | null>(null);
  const [docs, setDocs] = useState<AccountingDocRow[]>([]);
  const [filePreview, setFilePreview] = useState<AccountingDocPreview | null>(null);
  const [newDocType, setNewDocType] = useState("other");
  const [config, setConfig] = useState<AccountingConfig | null>(null);
  const [query, setQuery] = useState("");
  const [profitScope, setProfitScope] = useState<"stock" | "stockWanted" | "wanted">("stock");
  const [profitLocationId, setProfitLocationId] = useState("");
  const [priceSource, setPriceSource] = useState("");
  const [profitCondition, setProfitCondition] = useState("");
  const [excludedPlatforms, setExcludedPlatforms] = useState<Set<string>>(() => new Set());
  const [rowPrice, setRowPrice] = useState<Record<string, string>>({});
  const [ranked, setRanked] = useState<Record<string, { platform: string; profit: number }>>({});
  const [sellerKind, setSellerKind] = useState<SellerKind>("private");
  const [privateFees, setPrivateFees] = useState<PlatformFee[]>([]);
  const [companyFees, setCompanyFees] = useState<PlatformFee[]>([]);
  const platformFees = sellerKind === "company" ? companyFees : privateFees;
  const setActiveFees = (next: PlatformFee[]) => {
    if (sellerKind === "company") setCompanyFees(next);
    else setPrivateFees(next);
  };
  const [channelSummary, setChannelSummary] = useState<PlatformChannelSummary[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [costDraft, setCostDraft] = useState({
    incurredDate: new Date().toISOString().slice(0, 10),
    paidDate: new Date().toISOString().slice(0, 10),
    category: "packaging",
    amount: "",
    vendor: "",
    description: "",
  });
  const [limitDraft, setLimitDraft] = useState({
    year: String(new Date().getFullYear()),
    minWage: "4806,00",
    multiplier: "225",
    notes: "",
  });

  const load = useCallback(async () => {
    try {
      const cfg = await getAccountingConfig();
      setConfig(cfg);
      const opts: ProfitabilityOpts = {
        priceSource: priceSource || null,
        condition: profitCondition || null,
      };
      const [d, s, p, c, pr, lim, docsRows, locationRows, feeRows, summaryRows] = await Promise.all([
        fetchAccountingDashboard(from, to),
        listAccountingSales({ fromDate: from, toDate: to, query: query || undefined, limit: 200 }),
        listAccountingPurchases({ fromDate: from, toDate: to, query: query || undefined, limit: 200 }),
        listAccountingCosts({ fromDate: from, toDate: to, limit: 200 }),
        fetchProfitability(
          query || undefined,
          profitScope === "stockWanted",
          profitScope === "wanted",
          profitScope === "wanted" || !profitLocationId ? null : Number(profitLocationId),
          opts,
        ),
        listActivityLimits(),
        listAccountingDocs(),
        listLocations(),
        getPlatformFees(),
        fetchPlatformChannelSummary(),
      ]);
      setDash(d);
      setSales(s);
      setPurchases(p);
      setCosts(c);
      setProfit(pr);
      setLimits(lim);
      setDocs(docsRows);
      setLocations(locationRows);
      setSellerKind(feeRows.sellerKind === "company" ? "company" : "private");
      setPrivateFees(feeRows.privateFees?.length ? feeRows.privateFees : feeRows.fees);
      setCompanyFees(feeRows.companyFees?.length ? feeRows.companyFees : feeRows.fees);
      setChannelSummary(summaryRows);
      setPit(await fetchPit36(cfg.taxYear));
      setTax(await fetchTaxReport(cfg.taxYear));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [
    from,
    to,
    query,
    profitScope,
    profitLocationId,
    priceSource,
    profitCondition,
  ]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (tab !== "profit") return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      async function rank() {
        const next: Record<string, { platform: string; profit: number }> = {};
        for (const row of profit) {
          const typed = rowPrice[row.sku];
          const parsed = typed != null && typed.trim() ? parse(typed) : row.saleGrosze;
          const sale = typeof parsed === "number" ? parsed : 0;
          if (sale <= 0 || platformFees.length === 0) continue;
          let bestPlatform = "";
          let bestProfit = Number.NEGATIVE_INFINITY;
          for (const fee of platformFees) {
            const channel = fee.name.trim().toLowerCase();
            if (channel === "prywatnie" || channel === "telefon") continue;
            if (excludedPlatforms.has(channel)) continue;
            const sim = await simulateAccountingPrice(row.sku, sale, {
              platform: fee.name,
              priceSource: priceSource || null,
              condition: profitCondition || null,
            });
            if (sim.operatingProfitGrosze > bestProfit) {
              bestProfit = sim.operatingProfitGrosze;
              bestPlatform = fee.name;
            }
          }
          if (bestPlatform) next[row.sku] = { platform: bestPlatform, profit: bestProfit };
        }
        if (!cancelled) setRanked(next);
      }
      void rank().catch((err) => setError(errorMessage(err)));
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [tab, profit, platformFees, rowPrice, priceSource, profitCondition, excludedPlatforms, parse]);

  function saveSeller(kind: SellerKind) {
    const fees = kind === "company" ? companyFees : privateFees;
    void setPlatformFees({
      sellerKind: kind,
      fees,
      privateFees,
      companyFees,
    })
      .then((next) => {
        setSellerKind(next.sellerKind === "company" ? "company" : "private");
        setPrivateFees(next.privateFees);
        setCompanyFees(next.companyFees);
        notifyDataChanged();
      })
      .catch((err) => setError(errorMessage(err)));
  }
  useDataReload(load);

  useEffect(() => {
    const ids = new Set(purchases.map((row) => row.id));
    setPickedPurchases((cur) => {
      const next = new Set([...cur].filter((id) => ids.has(id)));
      return next.size === cur.size ? cur : next;
    });
  }, [purchases]);

  async function openCsvPreview(purchaseId: number, title: string) {
    try {
      const purchase = await getPurchase(purchaseId);
      const images: Record<string, string> = {};
      for (const item of purchase.items) {
        const src = catalogSrc(item.productSku);
        if (src) images[item.productSku] = src;
      }
      const body = csvImportDocumentBody(purchase, title, t, format, images);
      setCsvDoc({
        title,
        html: htmlDocument(title, body),
        body,
      });
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function confirmDeletePurchases(title: string, message: string, run: () => Promise<unknown>) {
    const ok = await confirm({ title, message, danger: true });
    if (ok !== true) return;
    try {
      await run();
      setPickedPurchases(new Set());
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const tabs: Array<{ id: Tab; key: MessageKey }> = [
    { id: "dash", key: "acc.tab.dash" },
    { id: "sales", key: "acc.tab.sales" },
    { id: "purchases", key: "acc.tab.purchases" },
    { id: "costs", key: "acc.tab.costs" },
    { id: "profit", key: "acc.tab.profit" },
    { id: "platforms", key: "acc.tab.platforms" },
    { id: "limit", key: "acc.tab.limit" },
    { id: "pit", key: "acc.tab.pit" },
    { id: "tax", key: "acc.tab.tax" },
    { id: "docs", key: "acc.tab.docs" },
    { id: "settings", key: "acc.tab.settings" },
  ];

  const barPct = Math.min(100, dash?.usagePct ?? 0);
  const dueYear = dash?.yearDueGrosze ?? 0;
  const costsYear = dash?.yearTaxCostsGrosze ?? 0;
  const chartMax = Math.max(dueYear, costsYear, 1);
  const chartH = (value: number) =>
    value <= 0 ? 4 : Math.max(6, Math.round((value / chartMax) * 100));

  return (
    <div className="flex flex-col gap-4">
      <StatusOk tone="error" text={error} onClose={() => setError(null)} />
      <StatusOk text={message} onClose={() => setMessage(null)} />

      <div className="flex flex-wrap items-center gap-2">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`app-btn ${tab === item.id ? "app-btn-primary" : "app-btn-secondary"}`}
            onClick={() => setTab(item.id)}
          >
            {t(item.key)}
          </button>
        ))}
        <InfoHover text={t("acc.disclaimer")} />
      </div>
      <p className="app-muted text-sm">{t(`acc.intro.${tab}` as MessageKey)}</p>

      <div className="app-card flex flex-wrap items-end gap-3 p-3 text-sm">
        {(["month", "quarter", "year", "custom"] as Period[]).map((kind) => (
          <label key={kind} className="flex items-center gap-2">
            <input
              type="radio"
              name="acc-period"
              checked={period === kind}
              onChange={() => setPeriod(kind)}
            />
            {t(`acc.period.${kind}` as MessageKey)}
          </label>
        ))}
        <InfoHover text={t("acc.periodHint")} />
        {period === "custom" ? (
          <>
            <input
              type="date"
              className="app-input"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
            />
            <input
              type="date"
              className="app-input"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
            />
          </>
        ) : null}
        {tab === "sales" || tab === "purchases" ? (
          <input
            className="app-input max-w-xs"
            placeholder={t("acc.search")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        ) : null}
      </div>

      {tab === "dash" && dash ? (
        <div className="flex flex-col gap-4">
          {dash.ceidgRequired && !hideCeidg ? (
            <StatusOk
              tone="error"
              className="font-medium"
              text={t("acc.ceidg")}
              onClose={() => setHideCeidg(true)}
            />
          ) : dash.alertLevel && !hideAlert ? (
            <StatusOk
              text={t("acc.alert", { pct: String(dash.alertLevel) })}
              onClose={() => setHideAlert(true)}
            />
          ) : null}
          <section className="flex flex-col gap-3">
            <h3 className="font-medium">{t("acc.sectionStock")}</h3>
            <div className="grid gap-3 md:grid-cols-2">
              <AccMetric
                label={t("acc.warehouseProfit")}
                value={format(dash.warehouseProfitGrosze)}
                hint={t("acc.warehouseProfitHint")}
              />
              <AccMetric
                label={t("acc.stock")}
                value={format(dash.warehouseValueGrosze)}
                hint={t("acc.stockHint")}
              />
            </div>
          </section>
          <section className="flex flex-col gap-3">
            <h3 className="font-medium">{t("acc.sectionLimit")}</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <AccMetric
                label={t("acc.dueQ")}
                value={format(dash.dueRevenueQuarterGrosze)}
                hint={t("acc.dueHint")}
              />
              <AccMetric
                label={t("acc.limit")}
                value={format(dash.limit.quarterlyLimitGrosze)}
                hint={t("acc.limitHint")}
              />
              <AccMetric
                label={t("acc.remaining")}
                value={format(dash.remainingGrosze)}
                hint={t("acc.remainingHint")}
              />
              <div className="app-card p-3">
                <p className="app-muted inline-flex items-center gap-1 text-sm">
                  {t("acc.usage", { pct: String(dash.usagePct), q: String(dash.quarter) })}
                  <InfoHover text={t("acc.usageHint")} />
                </p>
                <div className="mt-2 h-3 overflow-hidden rounded bg-[var(--border)]">
                  <div
                    className="h-full bg-[var(--accent)]"
                    style={{ width: `${barPct}%` }}
                  />
                </div>
              </div>
            </div>
          </section>
          <section className="flex flex-col gap-3">
            <h3 className="font-medium">{t("acc.sectionTax")}</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <AccMetric
                label={t("acc.taxRev")}
                value={format(dash.taxRevenueGrosze)}
                hint={t("acc.taxRevHint")}
              />
              <AccMetric
                label={t("acc.costs")}
                value={format(dash.taxCostsGrosze)}
                hint={t("acc.costsHint")}
              />
              <AccMetric
                label={t("acc.taxIncome")}
                value={format(dash.taxIncomeGrosze)}
                hint={t("acc.pitIncomeHint")}
              />
              <AccMetric
                label={t("acc.cash")}
                value={format(dash.cashReceivedGrosze)}
                hint={t("acc.cashHint")}
              />
              <AccMetric
                label={t("acc.ops")}
                value={format(dash.operatingCostsGrosze)}
                hint={t("acc.opsHint")}
              />
            </div>
          </section>
          <section className="flex flex-col gap-3">
            <h3 className="font-medium">{t("acc.sectionYear")}</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <AccMetric
                label={t("acc.yearDue")}
                value={format(dash.yearDueGrosze)}
                hint={t("acc.dueHint")}
              />
              <AccMetric
                label={t("acc.yearCosts")}
                value={format(dash.yearTaxCostsGrosze)}
                hint={t("acc.yearCostsHint")}
              />
              <AccMetric
                label={t("acc.orders")}
                value={String(dash.orderCount)}
                hint={t("acc.ordersHint")}
              />
              <AccMetric
                label={t("acc.sets")}
                value={String(dash.setsSold)}
                hint={t("acc.setsHint")}
              />
            </div>
          </section>
          <div className="grid gap-3 xl:grid-cols-2">
            <FinanceStats metrics={["revenue", "result", "orders"]} />
            <div className="app-card p-3">
              <p className="mb-2 text-sm font-medium">{t("acc.chart")}</p>
              <div className="flex h-32 items-end gap-4">
                <div
                  className="w-16 bg-[var(--accent)]"
                  style={{ height: `${chartH(dueYear)}%` }}
                  title={t("acc.yearDue")}
                />
                <div
                  className="w-16 bg-[color-mix(in_srgb,var(--text)_35%,transparent)]"
                  style={{ height: `${chartH(costsYear)}%` }}
                  title={t("acc.yearCosts")}
                />
              </div>
              <p className="app-muted mt-2 text-xs">
                {t("acc.yearDue")} · {t("acc.yearCosts")}
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {tab === "sales" ? (
        <div className="app-card overflow-auto p-0">
          <table className="w-full min-w-[70rem] text-left text-sm align-top">
            <thead>
              <tr className="app-muted border-b border-[var(--border)]">
                <th className="px-3 py-2">ID</th>
                <th className="px-3 py-2">{t("acc.date")}</th>
                <th className="px-3 py-2">{t("acc.paid")}</th>
                <th className="px-3 py-2">{t("acc.platform")}</th>
                <th className="px-3 py-2">{t("acc.order")}</th>
                <th className="px-3 py-2">{t("acc.buyer")}</th>
                <th className="px-3 py-2">SKU</th>
                <th className="px-3 py-2">{t("acc.set")}</th>
                <th className="px-3 py-2">{t("acc.qty")}</th>
                <th className="px-3 py-2">
                  <span className="inline-flex items-center gap-1">
                    {t("acc.due")}
                    <InfoHover text={t("acc.dueHint")} />
                  </span>
                </th>
                <th className="px-3 py-2">
                  <span className="inline-flex items-center gap-1">
                    {t("acc.taxRev")}
                    <InfoHover text={t("acc.taxRevHint")} />
                  </span>
                </th>
                <th className="px-3 py-2">
                  <span className="inline-flex items-center gap-1">
                    {t("acc.cash")}
                    <InfoHover text={t("acc.cashHint")} />
                  </span>
                </th>
                <th className="px-3 py-2">{t("acc.refund")}</th>
                <th className="px-3 py-2">{t("field.saleKind")}</th>
                <th className="px-3 py-2">{t("acc.status")}</th>
              </tr>
            </thead>
            <tbody>
              {sales.map((row) => (
                <tr key={row.id} className="border-b border-[var(--border)]">
                  <td className="px-3 py-2">{row.saleId ?? row.id}</td>
                  <td className="px-3 py-2">{row.saleDate}</td>
                  <td className="px-3 py-2">
                    <input
                      type="date"
                      className="app-input"
                      value={row.paymentDate ?? ""}
                      onChange={(e) => {
                        void updateAccountingSale(row.id, { paymentDate: e.target.value })
                          .then(() => load())
                          .catch((err) => setError(errorMessage(err)));
                      }}
                    />
                  </td>
                  <td className="px-3 py-2">{row.platform}</td>
                  <td className="px-3 py-2">
                    <input
                      className="app-input w-28"
                      defaultValue={row.orderNumber ?? ""}
                      onBlur={(e) => {
                        void updateAccountingSale(row.id, { orderNumber: e.target.value })
                          .then(() => load())
                          .catch((err) => setError(errorMessage(err)));
                      }}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      className="app-input w-28"
                      defaultValue={row.buyer ?? ""}
                      onBlur={(e) => {
                        void updateAccountingSale(row.id, { buyer: e.target.value })
                          .then(() => load())
                          .catch((err) => setError(errorMessage(err)));
                      }}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <DocSkuList lines={row.lines} fallbackSku={row.sku} fallbackName={row.setName} fallbackQty={row.qty} field="sku" />
                  </td>
                  <td className="px-3 py-2">
                    <DocSkuList lines={row.lines} fallbackSku={row.sku} fallbackName={row.setName} fallbackQty={row.qty} field="name" />
                  </td>
                  <td className="px-3 py-2">
                    <DocSkuList lines={row.lines} fallbackSku={row.sku} fallbackName={row.setName} fallbackQty={row.qty} field="qty" />
                  </td>
                  <td className="px-3 py-2">{format(row.dueRevenueGrosze)}</td>
                  <td className="px-3 py-2">{format(row.taxRevenueGrosze)}</td>
                  <td className="px-3 py-2">
                    <input
                      className="app-input w-24"
                      maxLength={MONEY_INPUT_MAX_LEN}
                      defaultValue={(row.cashReceivedGrosze / 100).toFixed(2).replace(".", ",")}
                      onBlur={(e) => {
                        try {
                          void updateAccountingSale(row.id, {
                            cashReceivedGrosze: toGrosze(parse, e.target.value),
                          })
                            .then(() => load())
                            .catch((err) => setError(errorMessage(err)));
                        } catch (err) {
                          setError(errorMessage(err));
                        }
                      }}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      className="app-input w-24"
                      maxLength={MONEY_INPUT_MAX_LEN}
                      defaultValue={(row.refundGrosze / 100).toFixed(2).replace(".", ",")}
                      onBlur={(e) => {
                        try {
                          void updateAccountingSale(row.id, {
                            refundGrosze: toGrosze(parse, e.target.value),
                          })
                            .then(() => load())
                            .catch((err) => setError(errorMessage(err)));
                        } catch (err) {
                          setError(errorMessage(err));
                        }
                      }}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <select
                      className="app-input"
                      value={row.saleKind || "UNREGISTERED_ACTIVITY"}
                      onChange={(e) => {
                        void updateAccountingSale(row.id, { saleKind: e.target.value })
                          .then(() => load())
                          .catch((err) => setError(errorMessage(err)));
                      }}
                    >
                      <option value="UNREGISTERED_ACTIVITY">{t("sale.kind.dn")}</option>
                      <option value="PRIVATE_ASSET">{t("sale.kind.private")}</option>
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <select
                      className="app-input"
                      value={row.orderStatus}
                      onChange={(e) => {
                        void updateAccountingSale(row.id, {
                          orderStatus: e.target.value,
                          cancelled: e.target.value === "cancelled" || e.target.value === "returned",
                        })
                          .then(() => load())
                          .catch((err) => setError(errorMessage(err)));
                      }}
                    >
                      <option value="open">{t("acc.st.open")}</option>
                      <option value="fulfilled">{t("acc.st.fulfilled")}</option>
                      <option value="cancelled">{t("acc.st.cancelled")}</option>
                      <option value="returned">{t("acc.st.returned")}</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === "purchases" ? (
        <div className="app-card overflow-auto p-0">
          <div className="flex flex-wrap gap-2 border-b border-[var(--border)] p-3">
            <button
              type="button"
              className="app-btn app-btn-danger"
              disabled={pickedPurchases.size === 0}
              onClick={() => {
                const ids = purchases.map((row) => row.id).filter((id) => pickedPurchases.has(id));
                void confirmDeletePurchases(
                  t("acc.deletePurchasesTitle"),
                  t("acc.deletePurchasesMsg", { n: ids.length }),
                  () => deleteAccountingPurchases(ids),
                );
              }}
            >
              {t("acc.deleteSelected")}
            </button>
            <button
              type="button"
              className="app-btn app-btn-danger"
              disabled={purchases.length === 0}
              onClick={() => {
                void confirmDeletePurchases(
                  t("acc.deleteAllPurchasesTitle"),
                  t("acc.deleteAllPurchasesMsg"),
                  () =>
                    deleteAccountingPurchasesFiltered({
                      fromDate: from,
                      toDate: to,
                      query: query || undefined,
                    }),
                );
              }}
            >
              {t("acc.deleteAll")}
            </button>
          </div>
          <table className="w-full min-w-[60rem] text-left text-sm align-top">
            <thead>
              <tr className="app-muted border-b border-[var(--border)]">
                <th className="px-3 py-2">
                  <input
                    type="checkbox"
                    checked={purchases.length > 0 && purchases.every((row) => pickedPurchases.has(row.id))}
                    onChange={(e) => {
                      setPickedPurchases(
                        e.target.checked ? new Set(purchases.map((row) => row.id)) : new Set(),
                      );
                    }}
                    aria-label={t("acc.deleteSelected")}
                  />
                </th>
                <th className="px-3 py-2">{t("acc.date")}</th>
                <th className="px-3 py-2">{t("acc.shop")}</th>
                <th className="px-3 py-2">SKU</th>
                <th className="px-3 py-2">{t("acc.set")}</th>
                <th className="px-3 py-2">EAN</th>
                <th className="px-3 py-2">{t("acc.qty")}</th>
                <th className="px-3 py-2">{t("acc.amount")}</th>
                <th className="px-3 py-2">{t("acc.doc")}</th>
                <th className="px-3 py-2">
                  <span className="inline-flex items-center gap-1">
                    {t("acc.kup")}
                    <InfoHover text={t("acc.kupHint")} />
                  </span>
                </th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {purchases.map((row) => (
                <tr key={row.id} className="border-b border-[var(--border)]">
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={pickedPurchases.has(row.id)}
                      onChange={(e) => {
                        setPickedPurchases((cur) => {
                          const next = new Set(cur);
                          if (e.target.checked) next.add(row.id);
                          else next.delete(row.id);
                          return next;
                        });
                      }}
                      aria-label={row.sku ?? row.setName ?? String(row.id)}
                    />
                  </td>
                  <td className="px-3 py-2">{row.purchaseDate}</td>
                  <td className="px-3 py-2">{row.vendor ?? "—"}</td>
                  <td className="px-3 py-2">
                    <DocSkuList
                      lines={row.lines}
                      fallbackSku={row.sku ?? "—"}
                      fallbackName={row.setName ?? "—"}
                      fallbackQty={row.qty}
                      field="sku"
                      onMore={
                        row.purchaseId
                          ? () => void openCsvPreview(row.purchaseId!, row.documentNumber || `CSV ${row.purchaseId}`)
                          : undefined
                      }
                    />
                  </td>
                  <td className="px-3 py-2">
                    <DocSkuList
                      lines={row.lines}
                      fallbackSku={row.sku ?? "—"}
                      fallbackName={row.setName ?? "—"}
                      fallbackQty={row.qty}
                      field="name"
                      onMore={
                        row.purchaseId
                          ? () => void openCsvPreview(row.purchaseId!, row.documentNumber || `CSV ${row.purchaseId}`)
                          : undefined
                      }
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      className="app-input w-28"
                      defaultValue={row.ean ?? ""}
                      onBlur={(e) => {
                        void updateAccountingPurchase(row.id, { ean: e.target.value })
                          .then(() => load())
                          .catch((err) => setError(errorMessage(err)));
                      }}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <DocSkuList lines={row.lines} fallbackSku={row.sku ?? "—"} fallbackName={row.setName ?? "—"} fallbackQty={row.qty} field="qty" />
                  </td>
                  <td className="px-3 py-2">{format(row.lineTotalGrosze)}</td>
                  <td className="px-3 py-2">
                    <input
                      className="app-input w-28"
                      defaultValue={row.documentNumber ?? ""}
                      onBlur={(e) => {
                        void updateAccountingPurchase(row.id, { documentNumber: e.target.value })
                          .then(() => load())
                          .catch((err) => setError(errorMessage(err)));
                      }}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={row.taxDeductible}
                      onChange={(e) => {
                        void updateAccountingPurchase(row.id, { taxDeductible: e.target.checked })
                          .then(() => load())
                          .catch((err) => setError(errorMessage(err)));
                      }}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      className="app-btn app-btn-danger"
                      onClick={() => {
                        void confirmDeletePurchases(
                          t("acc.deletePurchaseTitle"),
                          t("acc.deletePurchaseMsg"),
                          () => deleteAccountingPurchase(row.id),
                        );
                      }}
                    >
                      {t("common.delete")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === "costs" ? (
        <div className="flex flex-col gap-3">
          <form
            className="app-card grid gap-2 p-3 text-sm sm:grid-cols-5"
            onSubmit={(e) => {
              e.preventDefault();
              try {
                void createAccountingCost({
                  incurredDate: costDraft.incurredDate,
                  paidDate: costDraft.paidDate || null,
                  category: costDraft.category,
                  amountGrosze: toGrosze(parse, costDraft.amount),
                  currency: "PLN",
                  vendor: costDraft.vendor || null,
                  description: costDraft.description || null,
                  taxDeductible: true,
                })
                  .then(() => {
                    setCostDraft((d) => ({ ...d, amount: "", description: "" }));
                    setMessage(t("acc.costSaved"));
                    return load();
                  })
                  .catch((err) => setError(errorMessage(err)));
              } catch (err) {
                setError(errorMessage(err));
              }
            }}
          >
            <input
              type="date"
              className="app-input"
              value={costDraft.incurredDate}
              onChange={(e) => setCostDraft((d) => ({ ...d, incurredDate: e.target.value }))}
              required
            />
            <input
              type="date"
              className="app-input"
              value={costDraft.paidDate}
              onChange={(e) => setCostDraft((d) => ({ ...d, paidDate: e.target.value }))}
              aria-label={t("acc.paidDate")}
            />
            <select
              className="app-input"
              value={costDraft.category}
              onChange={(e) => setCostDraft((d) => ({ ...d, category: e.target.value }))}
            >
              {COST_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {t(`acc.cat.${cat}` as MessageKey)}
                </option>
              ))}
            </select>
            <input
              className="app-input"
              placeholder={t("acc.amount")}
              maxLength={MONEY_INPUT_MAX_LEN}
              value={costDraft.amount}
              onChange={(e) =>
                setCostDraft((d) => ({ ...d, amount: limitMoneyDraft(e.target.value) }))
              }
              required
            />
            <input
              className="app-input"
              placeholder={t("acc.shop")}
              value={costDraft.vendor}
              onChange={(e) => setCostDraft((d) => ({ ...d, vendor: e.target.value }))}
            />
            <button type="submit" className="app-btn app-btn-primary">
              {t("acc.addCost")}
            </button>
            <input
              className="app-input sm:col-span-5"
              placeholder={t("acc.desc")}
              value={costDraft.description}
              onChange={(e) => setCostDraft((d) => ({ ...d, description: e.target.value }))}
            />
          </form>
          <div className="app-card overflow-auto p-0">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="app-muted border-b border-[var(--border)]">
                  <th className="px-3 py-2">{t("acc.date")}</th>
                  <th className="px-3 py-2">{t("acc.paidDate")}</th>
                  <th className="px-3 py-2">{t("acc.category")}</th>
                  <th className="px-3 py-2">{t("acc.amount")}</th>
                  <th className="px-3 py-2">{t("acc.desc")}</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {costs.map((row) => (
                  <tr key={row.id} className="border-b border-[var(--border)]">
                    <td className="px-3 py-2">{row.incurredDate}</td>
                    <td className="px-3 py-2">{row.paidDate ?? "—"}</td>
                    <td className="px-3 py-2">{t(`acc.cat.${row.category}` as MessageKey)}</td>
                    <td className="px-3 py-2">{format(row.amountPlnGrosze)}</td>
                    <td className="px-3 py-2">{row.description ?? "—"}</td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        className="app-btn app-btn-danger"
                        onClick={() => {
                          void deleteAccountingCost(row.id)
                            .then(() => load())
                            .catch((err) => setError(errorMessage(err)));
                        }}
                      >
                        {t("common.delete")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === "profit" ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={`app-btn ${sellerKind === "private" ? "app-btn-primary" : "app-btn-secondary"}`}
              onClick={() => saveSeller("private")}
            >
              {t("acc.sellerPrivate")}
            </button>
            <button
              type="button"
              className={`app-btn ${sellerKind === "company" ? "app-btn-primary" : "app-btn-secondary"}`}
              onClick={() => saveSeller("company")}
            >
              {t("acc.sellerCompany")}
            </button>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <input
              className="app-input max-w-xs"
              placeholder={t("acc.search")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <PinnedSelect
              label={t("acc.profitScope")}
              value={profitScope}
              onChange={(value) =>
                setProfitScope(value as "stock" | "stockWanted" | "wanted")
              }
              options={[
                { value: "stock", label: t("acc.profitScope.stock") },
                { value: "stockWanted", label: t("acc.includeWanted") },
                { value: "wanted", label: t("acc.profitScope.wanted") },
              ]}
            />
            {profitScope !== "wanted" ? (
              <PinnedSelect
                label={t("field.warehouse")}
                value={profitLocationId}
                onChange={setProfitLocationId}
                options={[
                  { value: "", label: t("locations.allWarehouses") },
                  ...locations.map((location) => ({
                    value: String(location.id),
                    label: locationLabel(location),
                  })),
                ]}
              />
            ) : null}
            <PinnedSelect
              label={t("acc.priceSource")}
              value={priceSource}
              onChange={setPriceSource}
              options={[
                { value: "", label: t("acc.priceSource.auto") },
                { value: "history", label: t("acc.priceSource.history") },
                { value: "stored", label: t("acc.priceSource.stored") },
                { value: "bl", label: t("acc.priceSource.bl") },
                { value: "bo", label: t("acc.priceSource.bo") },
              ]}
            />
            <PinnedSelect
              label={t("acc.condition")}
              value={profitCondition}
              onChange={setProfitCondition}
              options={[
                { value: "", label: t("acc.conditionAll") },
                { value: "New", label: t("status.new") },
                { value: "Used", label: t("status.used") },
              ]}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="app-muted">{t("acc.profitPlatforms")}</span>
            {platformFees
              .filter((fee) => {
                const channel = fee.name.trim().toLowerCase();
                return channel !== "prywatnie" && channel !== "telefon";
              })
              .map((fee) => {
                const channel = fee.name.trim().toLowerCase();
                const included = !excludedPlatforms.has(channel);
                return (
                  <label key={fee.name} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={included}
                      onChange={() =>
                        setExcludedPlatforms((current) => {
                          const next = new Set(current);
                          if (next.has(channel)) next.delete(channel);
                          else next.add(channel);
                          return next;
                        })
                      }
                    />
                    {fee.name}
                  </label>
                );
              })}
          </div>
          <div className="app-card overflow-auto p-0">
            <table className="w-full min-w-[50rem] text-left text-sm">
              <thead>
                <tr className="app-muted border-b border-[var(--border)]">
                  <th className="px-3 py-2">SKU</th>
                  <th className="px-3 py-2">{t("acc.set")}</th>
                  <th className="px-3 py-2">{t("acc.buy")}</th>
                  <th className="px-3 py-2">{t("acc.sell")}</th>
                  <th className="px-3 py-2">{t("acc.bestPlatform")}</th>
                  <th className="px-3 py-2">{t("acc.opProfit")}</th>
                  <th className="px-3 py-2">{t("acc.result")}</th>
                </tr>
              </thead>
              <tbody>
                {profit.map((row) => {
                  const rank = ranked[row.sku];
                  const priceText =
                    rowPrice[row.sku] ??
                    (row.saleGrosze > 0 ? (row.saleGrosze / 100).toFixed(2).replace(".", ",") : "");
                  const profitGrosze = rank?.profit;
                  const tone =
                    profitGrosze == null
                      ? undefined
                      : profitGrosze > 0
                        ? "var(--ok)"
                        : profitGrosze < 0
                          ? "var(--danger)"
                          : undefined;
                  const worth =
                    profitGrosze == null
                      ? priceText.trim()
                        ? "—"
                        : t("acc.worthNone")
                      : profitGrosze > 0
                        ? t("acc.resultPlus")
                        : profitGrosze < 0
                          ? t("acc.resultMinus")
                          : t("acc.resultZero");
                  return (
                    <tr key={row.sku} className="border-b border-[var(--border)]">
                      <td className="px-3 py-2">{row.sku}</td>
                      <td className="px-3 py-2">{row.name}</td>
                      <td className="px-3 py-2">{format(row.purchaseGrosze)}</td>
                      <td className="px-3 py-2">
                        <input
                          className="app-input"
                          value={priceText}
                          maxLength={MONEY_INPUT_MAX_LEN}
                          aria-label={t("acc.simPrice")}
                          onChange={(e) =>
                            setRowPrice((current) => ({
                              ...current,
                              [row.sku]: limitMoneyDraft(e.target.value),
                            }))
                          }
                        />
                      </td>
                      <td className="px-3 py-2">
                        {rank ? <PlatformFeeLink name={rank.platform} label={t("acc.feeLink")} /> : "—"}
                      </td>
                      <td className="px-3 py-2" style={tone ? { color: tone } : undefined}>
                        {profitGrosze == null ? "—" : format(profitGrosze)}
                      </td>
                      <td className="px-3 py-2" style={tone ? { color: tone } : undefined}>
                        {worth}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === "platforms" ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={`app-btn ${sellerKind === "private" ? "app-btn-primary" : "app-btn-secondary"}`}
              onClick={() => saveSeller("private")}
            >
              {t("acc.sellerPrivate")}
            </button>
            <button
              type="button"
              className={`app-btn ${sellerKind === "company" ? "app-btn-primary" : "app-btn-secondary"}`}
              onClick={() => saveSeller("company")}
            >
              {t("acc.sellerCompany")}
            </button>
          </div>
          <p className="app-muted text-sm">{t("acc.smartHint")}</p>
          <p className="app-muted text-sm">{t("acc.olxHint")}</p>
          <form
            className="app-card overflow-auto p-0"
            onSubmit={(e) => {
              e.preventDefault();
              void setPlatformFees({
                sellerKind,
                fees: platformFees,
                privateFees,
                companyFees,
              })
                .then((next) => {
                  setSellerKind(next.sellerKind === "company" ? "company" : "private");
                  setPrivateFees(next.privateFees);
                  setCompanyFees(next.companyFees);
                  setMessage(t("acc.feeSaved"));
                  notifyDataChanged();
                })
                .catch((err) => setError(errorMessage(err)));
            }}
          >
            <table className="w-full min-w-[50rem] text-left text-sm">
              <thead>
                <tr className="app-muted border-b border-[var(--border)]">
                  <th className="px-3 py-2">{t("acc.platform")}</th>
                  <th className="px-3 py-2">{t("acc.feeCommission")}</th>
                  <th className="px-3 py-2">{t("acc.feeFixed")}</th>
                  <th className="px-3 py-2">{t("acc.feePayment")}</th>
                  <th className="px-3 py-2">{field("field.shipping")}</th>
                  <th className="px-3 py-2">{field("field.packaging")}</th>
                  <th className="px-3 py-2">{field("field.otherCosts")}</th>
                </tr>
              </thead>
              <tbody>
                {platformFees.map((fee, index) => (
                  <tr key={fee.name} className="border-b border-[var(--border)]">
                    <td className="px-3 py-2">
                      <PlatformFeeLink name={fee.name} label={t("acc.feeLink")} />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        className="app-input"
                        value={(fee.commissionBps / 100).toFixed(2).replace(".", ",")}
                        onChange={(e) => {
                          const pct = Number(e.target.value.replace(",", "."));
                          const next = [...platformFees];
                          next[index] = {
                            ...fee,
                            commissionBps: Number.isFinite(pct) ? Math.round(pct * 100) : 0,
                          };
                          setActiveFees(next);
                        }}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        className="app-input"
                        value={(fee.fixedFeeGrosze / 100).toFixed(2).replace(".", ",")}
                        onChange={(e) => {
                          try {
                            const next = [...platformFees];
                            next[index] = { ...fee, fixedFeeGrosze: toGrosze(parse, e.target.value) };
                            setActiveFees(next);
                          } catch {
                            /* keep typing */
                          }
                        }}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        className="app-input"
                        value={(fee.paymentBps / 100).toFixed(2).replace(".", ",")}
                        onChange={(e) => {
                          const pct = Number(e.target.value.replace(",", "."));
                          const next = [...platformFees];
                          next[index] = {
                            ...fee,
                            paymentBps: Number.isFinite(pct) ? Math.round(pct * 100) : 0,
                          };
                          setActiveFees(next);
                        }}
                      />
                    </td>
                    {(["shippingGrosze", "packagingGrosze", "otherGrosze"] as const).map((key) => (
                      <td key={key} className="px-3 py-2">
                        <input
                          className="app-input"
                          value={(fee[key] / 100).toFixed(2).replace(".", ",")}
                          onChange={(e) => {
                            try {
                              const next = [...platformFees];
                              next[index] = { ...fee, [key]: toGrosze(parse, e.target.value) };
                              setActiveFees(next);
                            } catch {
                              /* keep typing */
                            }
                          }}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="p-3">
              <button type="submit" className="app-btn app-btn-primary">
                {t("common.save")}
              </button>
            </div>
          </form>
          <div className="app-card overflow-auto p-0">
            <h3 className="px-3 py-2 font-semibold">{t("acc.channelSummary")}</h3>
            <table className="w-full min-w-[50rem] text-left text-sm">
              <thead>
                <tr className="app-muted border-b border-[var(--border)]">
                  <th className="px-3 py-2">{t("field.channel")}</th>
                  <th className="px-3 py-2">{t("acc.salesCount")}</th>
                  <th className="px-3 py-2">{t("acc.amount")}</th>
                  <th className="px-3 py-2">{field("field.commission")}</th>
                  <th className="px-3 py-2">{field("field.shipping")}</th>
                  <th className="px-3 py-2">{field("field.packaging")}</th>
                  <th className="px-3 py-2">{field("field.otherCosts")}</th>
                  <th className="px-3 py-2">{t("acc.warehouseProfit")}</th>
                </tr>
              </thead>
              <tbody>
                {channelSummary.map((row) => (
                  <tr key={row.channel} className="border-b border-[var(--border)]">
                    <td className="px-3 py-2">{row.channel}</td>
                    <td className="px-3 py-2">{row.salesCount}</td>
                    <td className="px-3 py-2">{format(row.revenueGrosze)}</td>
                    <td className="px-3 py-2">{format(row.commissionGrosze)}</td>
                    <td className="px-3 py-2">{format(row.shippingGrosze)}</td>
                    <td className="px-3 py-2">{format(row.packagingGrosze)}</td>
                    <td className="px-3 py-2">{format(row.otherGrosze)}</td>
                    <td className="px-3 py-2">{format(row.resultGrosze)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === "limit" ? (
        <div className="flex flex-col gap-3">
          {dash?.ceidgRequired && !hideCeidg ? (
            <StatusOk
              tone="error"
              className="font-medium"
              text={t("acc.ceidg")}
              onClose={() => setHideCeidg(true)}
            />
          ) : null}
          <p className="text-sm">
            <button
              type="button"
              className="text-[var(--accent)] hover:underline"
              onClick={() => void openExternalUrl("https://podatki.gov.pl/poradniki-i-informatory/dzialalnosc-nierejestrowana")}
            >
              {t("acc.limitGov")}
            </button>
            <InfoHover text={t("acc.limitHint")} />
          </p>
          <form
            className="app-card grid gap-2 p-3 text-sm sm:grid-cols-4"
            onSubmit={(e) => {
              e.preventDefault();
              try {
                void upsertActivityLimit({
                  year: Number(limitDraft.year),
                  minWageGrosze: toGrosze(parse, limitDraft.minWage),
                  multiplierPct: Number(limitDraft.multiplier),
                  notes: limitDraft.notes || null,
                })
                  .then(() => load())
                  .catch((err) => setError(errorMessage(err)));
              } catch (err) {
                setError(errorMessage(err));
              }
            }}
          >
            <input
              className="app-input"
              value={limitDraft.year}
              onChange={(e) => setLimitDraft((d) => ({ ...d, year: e.target.value }))}
            />
            <input
              className="app-input"
              maxLength={MONEY_INPUT_MAX_LEN}
              value={limitDraft.minWage}
              onChange={(e) =>
                setLimitDraft((d) => ({ ...d, minWage: limitMoneyDraft(e.target.value) }))
              }
            />
            <input
              className="app-input"
              value={limitDraft.multiplier}
              onChange={(e) => setLimitDraft((d) => ({ ...d, multiplier: e.target.value }))}
            />
            <button type="submit" className="app-btn app-btn-primary">
              {t("common.save")}
            </button>
          </form>
          <div className="app-card overflow-auto p-0">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="app-muted border-b border-[var(--border)]">
                  <th className="px-3 py-2">{t("acc.year")}</th>
                  <th className="px-3 py-2">{t("acc.minWage")}</th>
                  <th className="px-3 py-2">%</th>
                  <th className="px-3 py-2">{t("acc.limit")}</th>
                </tr>
              </thead>
              <tbody>
                {limits.map((row) => (
                  <tr key={row.id} className="border-b border-[var(--border)]">
                    <td className="px-3 py-2">{row.year}</td>
                    <td className="px-3 py-2">{format(row.minWageGrosze)}</td>
                    <td className="px-3 py-2">{row.multiplierPct}</td>
                    <td className="px-3 py-2">{format(row.quarterlyLimitGrosze)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === "pit" && pit ? (
        <div className="flex flex-col gap-3">
          <p className="app-muted text-sm">{pit.disclaimer}</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <AccMetric
              label={t("acc.taxRev")}
              value={format(pit.taxRevenueGrosze)}
              hint={t("acc.taxRevHint")}
            />
            <AccMetric
              label={t("acc.costs")}
              value={format(pit.taxCostsGrosze)}
              hint={t("acc.costsHint")}
            />
            <AccMetric
              label={t("acc.taxIncome")}
              value={format(pit.taxIncomeGrosze)}
              hint={t("acc.pitIncomeHint")}
            />
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="app-btn app-btn-secondary"
              onClick={() => {
                void (async () => {
                  const path = await save({
                    defaultPath: `pit36-${pit.year}.csv`,
                    filters: [{ name: "CSV", extensions: ["csv"] }],
                  });
                  if (!path || Array.isArray(path)) return;
                  await exportPit36(pit.year, path, "csv");
                  setMessage(t("acc.exported"));
                })().catch((err) => setError(errorMessage(err)));
              }}
            >
              CSV
            </button>
            <button
              type="button"
              className="app-btn app-btn-secondary"
              onClick={() => {
                void (async () => {
                  const path = await save({
                    defaultPath: `pit36-${pit.year}.xlsx`,
                    filters: [{ name: "Excel", extensions: ["xlsx"] }],
                  });
                  if (!path || Array.isArray(path)) return;
                  await exportPit36(pit.year, path, "xlsx");
                  setMessage(t("acc.exported"));
                })().catch((err) => setError(errorMessage(err)));
              }}
            >
              XLSX
            </button>
          </div>
        </div>
      ) : null}

      {tab === "tax" && tax ? (
        <div className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="app-card p-3">
              <p className="app-muted inline-flex items-center gap-1 text-xs">
                {t("tax.quarterDue")}
                <InfoHover text={t("acc.limitHint")} />
              </p>
              <p className="font-semibold">{format(tax.dnDueQuarterGrosze)} / {format(tax.dnLimitGrosze)}</p>
            </div>
            <div className="app-card p-3">
              <p className="app-muted text-xs">{t("tax.yearReceived")}</p>
              <p className="font-semibold">{format(tax.dnReceivedGrosze)}</p>
            </div>
            <div className="app-card p-3">
              <p className="app-muted text-xs">{t("tax.yearIncome")}</p>
              <p className="font-semibold">{format(tax.dnIncomeGrosze)}</p>
            </div>
          </div>
          <p className="app-muted text-sm">{tax.pitScaleNote}</p>
          <form
            className="app-card flex flex-wrap items-end gap-2 p-3"
            onSubmit={(e) => {
              e.preventDefault();
              try {
                void addOtherIncome({
                  incomeDate: new Date().toISOString().slice(0, 10),
                  amountGrosze: toGrosze(parse, otherIncome),
                })
                  .then(() => load())
                  .catch((err) => setError(errorMessage(err)));
              } catch (err) {
                setError(errorMessage(err));
              }
            }}
          >
            <label className="flex flex-col gap-1 text-sm">
              <span className="app-muted">{t("tax.otherIncome")}</span>
              <input
                className="app-input"
                value={otherIncome}
                onChange={(e) => setOtherIncome(limitMoneyDraft(e.target.value))}
              />
            </label>
            <button type="submit" className="app-btn app-btn-primary">{t("common.save")}</button>
            <p className="app-muted text-sm">{format(tax.otherIncomeGrosze)}</p>
          </form>
          <div className="app-card overflow-auto p-0">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="app-muted border-b border-[var(--border)]">
                  <th className="px-3 py-2">{t("acc.date")}</th>
                  <th className="px-3 py-2">{t("tax.bought")}</th>
                  <th className="px-3 py-2">{t("acc.amount")}</th>
                  <th className="px-3 py-2">{t("tax.cost")}</th>
                  <th className="px-3 py-2">
                    <span className="inline-flex items-center gap-1">
                      {t("tax.privatePit")}
                      <InfoHover text={t("acc.privatePitHint")} />
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {tax.privateRows.map((row) => (
                  <tr key={`${row.saleId}-${row.saleDate}`} className="border-b border-[var(--border)]">
                    <td className="px-3 py-2">{row.saleDate}</td>
                    <td className="px-3 py-2">{row.purchaseDate ?? "—"}</td>
                    <td className="px-3 py-2">{format(row.saleGrosze)}</td>
                    <td className="px-3 py-2">{format(row.costGrosze)}</td>
                    <td className="px-3 py-2">{row.taxable ? t("tax.yes") : t("tax.no")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="app-card grid gap-2 p-3 text-sm sm:grid-cols-3">
            <label className="flex flex-col gap-1">
              <span className="app-muted inline-flex items-center gap-1">
                {t("tax.vatStatus")}
                <InfoHover text={t("acc.vatHint")} />
              </span>
              <select
                className="app-input"
                value={tax.vatStatus}
                onChange={(e) => {
                  void setVatStatus(e.target.value)
                    .then(() => load())
                    .catch((err) => setError(errorMessage(err)));
                }}
              >
                <option value="exempt">{t("tax.vat.exempt")}</option>
                <option value="active">{t("tax.vat.active")}</option>
                <option value="review">{t("tax.vat.review")}</option>
              </select>
            </label>
            <p>{t("tax.vatSales")}: {format(tax.vatSalesGrosze)}</p>
            <p>{t("tax.vatLimit")}: {format(tax.vatLimitGrosze)}</p>
          </div>
        </div>
      ) : null}

      {tab === "docs" ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <InfoHover text={t("acc.docsHint")} />
            <select
              className="app-input max-w-xs"
              value={newDocType}
              onChange={(e) => setNewDocType(e.target.value)}
              aria-label={t("acc.docType")}
            >
              <option value="other">{t("acc.docOther")}</option>
              <option value="pz">{t("move.pz")}</option>
              <option value="wz">{t("field.issueNumber")}</option>
              <option value="mm">{t("field.mm")}</option>
            </select>
          <button
            type="button"
            className="app-btn app-btn-primary self-start"
            onClick={() => {
              void (async () => {
                const path = await open({ multiple: false });
                if (!path || Array.isArray(path)) return;
                await addAccountingDoc({
                  docDate: new Date().toISOString().slice(0, 10),
                  docType: newDocType,
                  sourcePath: path,
                });
                await load();
              })().catch((err) => setError(errorMessage(err)));
            }}
          >
            {t("acc.addDoc")}
          </button>
          </div>
          <div className="app-card overflow-auto p-0">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="app-muted border-b border-[var(--border)]">
                  <th className="px-3 py-2">{t("acc.date")}</th>
                  <th className="px-3 py-2">{t("acc.docType")}</th>
                  <th className="px-3 py-2">{t("acc.file")}</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {docs.map((row) => (
                  <tr key={row.id} className="border-b border-[var(--border)]">
                    <td className="px-3 py-2">{row.docDate}</td>
                    <td className="px-3 py-2">
                      {row.docType === "pz"
                        ? t("move.pz")
                        : row.docType === "wz"
                          ? t("field.issueNumber")
                          : row.docType === "mm"
                            ? t("field.mm")
                            : t("acc.docOther")}
                    </td>
                    <td className="px-3 py-2">{row.originalName ?? row.filePath}</td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        className="app-btn app-btn-secondary"
                        onClick={() => {
                          void readAccountingDoc(row.id)
                            .then(setFilePreview)
                            .catch((err) => setError(errorMessage(err)));
                        }}
                      >
                        {t("docs.preview")}
                      </button>
                      <button
                        type="button"
                        className="app-btn app-btn-danger"
                        onClick={() => {
                          void deleteAccountingDoc(row.id)
                            .then(() => load())
                            .catch((err) => setError(errorMessage(err)));
                        }}
                      >
                        {t("common.delete")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === "settings" && config ? (
        <form
          className="app-card flex max-w-lg flex-col gap-3 p-4 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void setAccountingConfig({
              originPl: config.originPl,
              accountingEnabled: config.accountingEnabled,
              taxYear: config.taxYear,
              costMethod: config.costMethod,
              baseCurrency: "PLN",
            })
              .then((next) => {
                setConfig(next);
                setMessage(t("acc.cfgSaved"));
              })
              .catch((err) => setError(errorMessage(err)));
          }}
        >
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={config.originPl}
              onChange={(e) =>
                setConfig((c) => (c ? { ...c, originPl: e.target.checked } : c))
              }
            />
            {t("acc.originPl")}
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={config.accountingEnabled}
              disabled={!config.originPl}
              onChange={(e) =>
                setConfig((c) => (c ? { ...c, accountingEnabled: e.target.checked } : c))
              }
            />
            {t("acc.enable")}
          </label>
          <label className="flex flex-col gap-1">
            <span className="app-muted">{t("acc.year")}</span>
            <input
              className="app-input"
              type="number"
              value={config.taxYear}
              onChange={(e) =>
                setConfig((c) => (c ? { ...c, taxYear: Number(e.target.value) } : c))
              }
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="app-muted inline-flex items-center gap-1">
              {t("acc.costMethod")}
              <InfoHover text={t("acc.costMethodHint")} />
            </span>
            <select
              className="app-input"
              value={config.costMethod}
              onChange={(e) =>
                setConfig((c) => (c ? { ...c, costMethod: e.target.value } : c))
              }
            >
              <option value="on_sale">{t("acc.costOnSale")}</option>
              <option value="incurred">{t("acc.costIncurred")}</option>
            </select>
          </label>
          <button type="submit" className="app-btn app-btn-primary self-start">
            {t("common.save")}
          </button>
        </form>
      ) : null}
      {dialog}
      {csvDoc ? (
        <PaperPreview
          title={csvDoc.title}
          html={csvDoc.html}
          printLabel={t("docs.print")}
          onPrint={() => printHtmlDocument(csvDoc.title, csvDoc.body)}
          onClose={() => setCsvDoc(null)}
        />
      ) : null}
      {filePreview ? <FilePreview file={filePreview} onClose={() => setFilePreview(null)} /> : null}
    </div>
  );
}

function AccMetric({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="app-card p-3">
      <p className="app-muted inline-flex items-center gap-1 text-xs">
        {label}
        <InfoHover text={hint} />
      </p>
      <p className="mt-1 font-semibold">{value}</p>
    </div>
  );
}

const PLATFORM_FEE_URL: Record<string, string> = {
  allegro: "https://help.allegro.com/pl/fees/pl",
  olx: "https://pomoc.olx.pl/olxplhelp/s/article/Cennik-w-kategorii-Dla-Dzieci",
  ebay: "https://www.ebay.pl/strefasprzedawcy/jak-zaczac-sprzedawac/oplaty",
  amazon: "https://sell.amazon.pl/oplaty",
  bricklink: "https://www.bricklink.com/help.asp?helpID=38",
  brickowl: "https://www.brickowl.com/help/store-fees",
};

function PlatformFeeLink({ name, label }: { name: string; label: string }) {
  const url = PLATFORM_FEE_URL[name.trim().toLowerCase()];
  return (
    <span className="inline-flex items-center gap-2">
      {url ? (
        <button
          type="button"
          className="app-icon-btn"
          aria-label={`${label}: ${name}`}
          title={`${label}: ${name}`}
          onClick={() => void openExternalUrl(url)}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="currentColor"
              d="M14 3h7v7h-2V6.41l-9.29 9.3-1.42-1.42 9.3-9.29H14V3zM5 5h6v2H7v10h10v-4h2v6H5V5z"
            />
          </svg>
        </button>
      ) : null}
      <span>{name}</span>
    </span>
  );
}

function DocSkuList({
  lines,
  fallbackSku,
  fallbackName,
  fallbackQty,
  field,
  onMore,
}: {
  lines: AccountingDocLine[] | undefined;
  fallbackSku: string;
  fallbackName: string;
  fallbackQty: number;
  field: "sku" | "name" | "qty";
  onMore?: () => void;
}) {
  const { t } = useI18n();
  const rows =
    lines && lines.length > 0
      ? lines
      : [{ sku: fallbackSku, name: fallbackName, qty: fallbackQty }];
  const compact = compactDocLines(rows);
  if (compact.extra > 0 && field !== "qty") {
    return onMore ? (
      <button type="button" className="text-[var(--accent)] hover:underline" onClick={onMore}>
        {t("acc.moreLines", { n: rows.length })}
      </button>
    ) : (
      <span className="app-muted">{t("acc.moreLines", { n: rows.length })}</span>
    );
  }
  if (field === "qty" && compact.extra > 0) {
    return <span>{fallbackQty}</span>;
  }
  return (
    <div className="flex flex-col gap-1">
      {compact.shown.map((line) =>
        field === "sku" ? (
          <SkuLink key={`${line.sku}-${line.name}`} sku={line.sku} />
        ) : field === "name" ? (
          <NameWarehouseLink key={`${line.sku}-${line.name}`} sku={line.sku}>
            {line.name}
          </NameWarehouseLink>
        ) : (
          <span key={`${line.sku}-${line.name}`}>{line.qty}</span>
        ),
      )}
    </div>
  );
}
