import { useI18n } from "../i18n";
import { formatDateTime } from "../lib/date";
import type { StoredPriceStamp } from "../lib/priceFetchStamp";

export function PriceStamp({ stamp }: { stamp: StoredPriceStamp | null }) {
  const { t } = useI18n();
  return (
    <p className="app-ok app-ok-stamp">
      {stamp
        ? t("prices.lastUpdatedFrom", {
            when: formatDateTime(stamp.at),
            source: stamp.source,
          })
        : t("prices.neverUpdated")}
    </p>
  );
}
