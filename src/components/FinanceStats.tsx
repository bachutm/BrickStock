import { useEffect, useState } from "react";
import { BarChart } from "./BarChart";
import { useI18n } from "../i18n";
import { useMoney } from "../lib/CurrencyProvider";
import {
  fetchFinanceSeries,
  type FinanceMonth,
  type FinanceRange,
} from "../lib/reportsApi";

type Metric = "revenue" | "purchases" | "result" | "orders" | "items" | "customers";

function metricValue(row: FinanceMonth, metric: Metric): number {
  if (metric === "purchases") return row.purchaseGrosze;
  if (metric === "result") return row.resultGrosze;
  if (metric === "orders") return row.orderCount ?? 0;
  if (metric === "items") return row.itemCount ?? 0;
  if (metric === "customers") return row.customerCount ?? 0;
  return row.revenueGrosze;
}

export function FinanceStats({
  metrics = ["revenue", "purchases", "result", "orders", "items", "customers"],
}: {
  metrics?: Metric[];
}) {
  const { t } = useI18n();
  const { format } = useMoney();
  const [metric, setMetric] = useState<Metric>(metrics[0] ?? "revenue");
  const [range, setRange] = useState<FinanceRange>("12m");
  const [metricOpen, setMetricOpen] = useState(false);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [series, setSeries] = useState<FinanceMonth[]>([]);

  useEffect(() => {
    void fetchFinanceSeries(range)
      .then(setSeries)
      .catch(() => setSeries([]));
  }, [range]);

  const metricLabel =
    metric === "purchases"
      ? t("charts.purchases")
      : metric === "result"
        ? t("charts.result")
        : metric === "orders"
          ? t("charts.orders")
          : metric === "items"
            ? t("charts.items")
            : metric === "customers"
              ? t("charts.customers")
              : t("charts.revenue");
  const rangeLabel =
    range === "3m"
      ? t("charts.range3m")
      : range === "6m"
        ? t("charts.range6m")
        : range === "24m"
          ? t("charts.range24m")
          : range === "year"
            ? t("charts.rangeYear")
            : range === "prev"
              ? t("charts.rangePrev")
              : range === "all"
                ? t("charts.rangeAll")
                : t("charts.range12m");
  const money = metric === "revenue" || metric === "purchases" || metric === "result";
  const open = metricOpen || rangeOpen;

  return (
    <section className="app-card relative z-10 p-4">
      <h3 className="mb-3 font-medium">{t("charts.stats")}</h3>
      <div className="relative mb-3">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            className={`app-disclosure !px-3 !py-2${metricOpen ? " is-open" : ""}`}
            aria-expanded={metricOpen}
            onClick={() => {
              setMetricOpen((value) => !value);
              setRangeOpen(false);
            }}
          >
            <span>
              <span className="app-disclosure-title text-sm">{t("charts.resultField")}</span>
              <span className="app-disclosure-sub block">{metricLabel}</span>
            </span>
            <span className={`app-disclosure-chevron !h-5 !w-5 !text-xs${metricOpen ? " is-open" : ""}`} aria-hidden>
              ▸
            </span>
          </button>
          <button
            type="button"
            className={`app-disclosure !px-3 !py-2${rangeOpen ? " is-open" : ""}`}
            aria-expanded={rangeOpen}
            onClick={() => {
              setRangeOpen((value) => !value);
              setMetricOpen(false);
            }}
          >
            <span>
              <span className="app-disclosure-title text-sm">{t("charts.rangeField")}</span>
              <span className="app-disclosure-sub block">{rangeLabel}</span>
            </span>
            <span className={`app-disclosure-chevron !h-5 !w-5 !text-xs${rangeOpen ? " is-open" : ""}`} aria-hidden>
              ▸
            </span>
          </button>
        </div>
        {open ? (
          <div className="absolute left-0 right-0 top-full z-30 mt-1 flex flex-wrap gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 shadow-[var(--shadow)]">
            {metricOpen
              ? metrics.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={metric === value ? "app-btn app-btn-primary" : "app-btn app-btn-secondary"}
                    onClick={() => {
                      setMetric(value);
                      setMetricOpen(false);
                    }}
                  >
                    {value === "purchases"
                      ? t("charts.purchases")
                      : value === "result"
                        ? t("charts.result")
                        : value === "orders"
                          ? t("charts.orders")
                          : value === "items"
                            ? t("charts.items")
                            : value === "customers"
                              ? t("charts.customers")
                              : t("charts.revenue")}
                  </button>
                ))
              : (
                  [
                    ["3m", t("charts.range3m")],
                    ["6m", t("charts.range6m")],
                    ["12m", t("charts.range12m")],
                    ["24m", t("charts.range24m")],
                    ["year", t("charts.rangeYear")],
                    ["prev", t("charts.rangePrev")],
                    ["all", t("charts.rangeAll")],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={range === value ? "app-btn app-btn-primary" : "app-btn app-btn-secondary"}
                    onClick={() => {
                      setRange(value);
                      setRangeOpen(false);
                    }}
                  >
                    {label}
                  </button>
                ))}
          </div>
        ) : null}
      </div>
      <BarChart
        rows={series.map((row) => ({
          label: range.endsWith("m") ? row.month.slice(5) : row.month,
          value: metricValue(row, metric),
        }))}
        format={money ? format : (value) => String(value)}
      />
    </section>
  );
}
