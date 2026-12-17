import { useI18n } from "../i18n";
import type { QuotaStatus } from "../lib/apiQuota";
import type { ConnectedAccountsStatus } from "../lib/settingsApi";

const PROVIDERS = ["bricklink", "brickowl", "rebrickable"] as const;

const SHORT: Record<(typeof PROVIDERS)[number], string> = {
  bricklink: "BL",
  brickowl: "BO",
  rebrickable: "RB",
};

const NAME: Record<(typeof PROVIDERS)[number], string> = {
  bricklink: "BrickLink",
  brickowl: "BrickOwl",
  rebrickable: "Rebrickable",
};

export function ApiQuotaBar({
  rows,
  accounts,
}: {
  rows: QuotaStatus[];
  accounts: ConnectedAccountsStatus | null;
}) {
  const { t } = useI18n();
  if (!accounts) return null;
  const visible = PROVIDERS.flatMap((id) => {
    if (!accounts[id].connected) return [];
    const row = rows.find((item) => item.provider === id);
    return row ? [row] : [];
  });
  if (visible.length === 0) return null;
  return (
    <div className="api-quota-bar" role="status" aria-label={t("api.quotaMeter")}>
      {visible.map((row) => {
        const id = row.provider as (typeof PROVIDERS)[number];
        const pct = row.limit > 0 ? Math.min(100, Math.round((row.count / row.limit) * 100)) : 0;
        const tone = row.blocked ? "is-blocked" : row.warn ? "is-warn" : "";
        return (
          <div
            key={row.provider}
            className={`api-quota-item ${tone}`}
            title={t("api.quotaMeterTitle", {
              provider: NAME[id] ?? row.provider,
              count: row.count,
              limit: row.limit,
            })}
          >
            <span className="api-quota-name">{SHORT[id] ?? row.provider}</span>
            <span className="api-quota-track" aria-hidden="true">
              <span className="api-quota-fill" style={{ width: `${pct}%` }} />
            </span>
            <span className="api-quota-count">
              {row.count}/{row.limit}
            </span>
          </div>
        );
      })}
    </div>
  );
}
