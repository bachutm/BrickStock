import { useI18n } from "../i18n";
import { formatDateTime } from "../lib/date";
import type { StoredPriceStamp } from "../lib/priceFetchStamp";

export function PriceStamp({
  stamp,
  stamps,
}: {
  stamp?: StoredPriceStamp | null;
  stamps?: StoredPriceStamp[];
}) {
  const { t } = useI18n();
  const rows = stamps && stamps.length > 0 ? stamps : stamp ? [stamp] : [];
  if (rows.length === 0) {
    return <p className="app-ok app-ok-stamp">{t("prices.neverUpdated")}</p>;
  }
  return (
    <div className="flex flex-col gap-1">
      {rows.map((row) => (
        <p key={`${row.source}-${row.at}`} className="app-ok app-ok-stamp">
          {t("prices.lastUpdatedFrom", {
            when: formatDateTime(row.at),
            source: row.source,
          })}
        </p>
      ))}
    </div>
  );
}
