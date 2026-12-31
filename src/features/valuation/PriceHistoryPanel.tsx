import { useEffect, useState } from "react";
import { type MessageKey, useI18n } from "../../i18n";
import { errorMessage } from "../../lib/api";
import { listProductPriceHistory } from "../../lib/inventoryApi";
import { useMoney } from "../../lib/CurrencyProvider";
import { StatusOk } from "../../components/StatusOk";
import type { PriceHistoryRow } from "../../types/inventory";

type Props = {
  productId: number;
  productSku: string;
};

export function PriceHistoryPanel({ productId, productSku }: Props) {
  const { t } = useI18n();
  const { format } = useMoney();
  const [rows, setRows] = useState<PriceHistoryRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setRows(null);
    listProductPriceHistory(productId)
      .then((data) => {
        if (!alive) return;
        setRows(data);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setError(errorMessage(err));
      });
    return () => {
      alive = false;
    };
  }, [productId]);

  const groups = new Map<string, PriceHistoryRow[]>();
  for (const row of rows ?? []) {
    const list = groups.get(row.instanceNumber) ?? [];
    list.push(row);
    groups.set(row.instanceNumber, list);
  }

  return (
    <section>
      <h4 className="mb-3 font-semibold tracking-tight">
        {t("priceHistory.product", { sku: productSku })}
      </h4>
      <StatusOk tone="error" text={error} onClose={() => setError(null)} />
      {rows === null ? (
        <p className="app-muted text-sm">{t("common.loading")}</p>
      ) : rows.length === 0 ? (
        <p className="app-muted text-sm">{t("priceHistory.empty")}</p>
      ) : (
        <div className="space-y-4">
          {[...groups.entries()].map(([instance, points]) => {
            const values = points.map((point) => point.marketValueGrosze);
            const current = values[0] ?? 0;
            const previous = values[1];
            const low = Math.min(...values);
            const high = Math.max(...values);
            const delta = previous == null ? 0 : current - previous;
            const seq = instance.includes(".") ? instance.slice(instance.lastIndexOf(".") + 1) : instance;
            return (
              <div key={instance}>
                <p className="mb-1 text-sm font-medium tabular-nums">{seq || "—"}</p>
                <p className="app-muted mb-1 text-xs">
                  {t("priceHistory.current")} {format(current)}
                  {" · "}
                  {t("priceHistory.low")} {format(low)}
                  {" · "}
                  {t("priceHistory.high")} {format(high)}
                  {" · "}
                  {t("priceHistory.change")} {delta > 0 ? "+" : ""}
                  {format(delta)}
                </p>
                <PriceChart values={values} />
              </div>
            );
          })}
          <table className="app-table">
            <thead>
              <tr>
                <th>{t("field.date")}</th>
                <th>{t("field.instance")}</th>
                <th>{t("field.valuation")}</th>
                <th>{t("priceHistory.source")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{formatTimestamp(row.recordedAt)}</td>
                  <td className="tabular-nums">
                    {row.instanceNumber.includes(".")
                      ? row.instanceNumber.slice(row.instanceNumber.lastIndexOf(".") + 1)
                      : row.instanceNumber || "—"}
                  </td>
                  <td>{format(row.marketValueGrosze)}</td>
                  <td>
                    {t(originKey(row.origin))}
                    {row.note ? ` · ${row.note}` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function PriceChart({ values }: { values: number[] }) {
  if (values.length === 0) return null;
  const width = 320;
  const height = 96;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(max - min, 1);
  const coords = values.map((value, index) => {
    const x =
      values.length === 1 ? width / 2 : (index / (values.length - 1)) * (width - 8) + 4;
    const y = height - 8 - ((value - min) / span) * (height - 16);
    return { x, y };
  });
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-24 w-full text-[var(--accent)]" role="img">
      {coords.length > 1 ? (
        <polyline
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          points={coords.map((point) => `${point.x},${point.y}`).join(" ")}
        />
      ) : (
        <circle cx={coords[0].x} cy={coords[0].y} r="3" fill="currentColor" />
      )}
    </svg>
  );
}

function originKey(origin: string): MessageKey {
  if (origin === "manual") return "priceHistory.origin.manual";
  if (origin === "market") return "priceHistory.origin.market";
  if (origin === "demo") return "priceHistory.origin.demo";
  return "priceHistory.origin.unknown";
}

function formatTimestamp(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(value);
  if (!match) return value;
  return `${match[3]}.${match[2]}.${match[1]} ${match[4]}:${match[5]}`;
}
