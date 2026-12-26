import { CountryFlag } from "./CountryFlag";
import type { CustomerChart } from "../lib/reportsApi";

function splitName(name: string): { first: string; last: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: "—", last: "" };
  if (parts.length === 1) return { first: parts[0], last: "" };
  return { first: parts[0], last: parts.slice(1).join(" ") };
}

export function CustomerChartList({ rows }: { rows: CustomerChart[] }) {
  const max = Math.max(1, ...rows.map((row) => row.orderCount));
  if (rows.length === 0) return null;
  return (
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
  );
}
