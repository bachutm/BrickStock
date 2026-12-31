import { useEffect, useState } from "react";
import { CountryFlag } from "./CountryFlag";
import { useI18n } from "../i18n";
import { listCustomers } from "../lib/customersApi";
import type { CustomerChart } from "../lib/reportsApi";

function splitName(name: string): { first: string; last: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: "—", last: "" };
  if (parts.length === 1) return { first: parts[0], last: "" };
  return { first: parts[0], last: parts.slice(1).join(" ") };
}

function customerCreatedMs(value: string | undefined): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  const withT = trimmed.includes("T") ? trimmed : trimmed.replace(" ", "T");
  const iso =
    withT.endsWith("Z") || /[+-]\d{2}:\d{2}$/.test(withT) ? withT : `${withT}Z`;
  const at = Date.parse(iso);
  return Number.isNaN(at) ? null : at;
}

export function CustomerChartList({ rows }: { rows: CustomerChart[] }) {
  const { t } = useI18n();
  const [total, setTotal] = useState<number | null>(null);
  const [fresh, setFresh] = useState<number | null>(null);
  const max = Math.max(1, ...rows.map((row) => row.orderCount));

  useEffect(() => {
    let alive = true;
    void listCustomers()
      .then((list) => {
        if (!alive) return;
        const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
        const stamps = list.map((row) => customerCreatedMs(row.createdAt));
        setTotal(list.length);
        setFresh(
          stamps.some((at) => at == null)
            ? null
            : stamps.filter((at) => (at ?? 0) >= cutoff).length,
        );
      })
      .catch(() => {
        if (!alive) return;
        setTotal(null);
        setFresh(null);
      });
    return () => {
      alive = false;
    };
  }, [rows]);

  return (
    <>
      <div className="mb-3 flex gap-4">
        <div>
          <span className="app-muted block text-xs">{t("charts.customerCount")}</span>
          <span className="text-2xl font-semibold tracking-tight">{total ?? "—"}</span>
        </div>
        <div>
          <span className="app-muted block text-xs">{t("charts.customerNew30")}</span>
          <span className="text-2xl font-semibold tracking-tight">{fresh ?? "—"}</span>
        </div>
      </div>
      <p className="app-muted mb-2 text-xs">{t("charts.orders")}</p>
      {rows.length === 0 ? null : (
        <ul className="space-y-2">
          {rows.map((row) => {
            const { first, last } = splitName(row.name);
            return (
              <li key={`${row.name}-${row.orderCount}`} className="text-sm">
                <div className="flex items-center gap-2">
                  <CountryFlag code={row.country} />
                  <span className="min-w-0 flex-1 truncate" title={row.name}>
                    {first}
                    {last ? ` ${last}` : ""}
                  </span>
                  <span className="shrink-0 tabular-nums">{row.orderCount}</span>
                </div>
                <span className="mt-1 block h-2 rounded bg-[var(--surface-2)]">
                  <span
                    className="block h-2 rounded bg-[var(--accent)]"
                    style={{ width: `${Math.max(8, Math.round((row.orderCount / max) * 100))}%` }}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
