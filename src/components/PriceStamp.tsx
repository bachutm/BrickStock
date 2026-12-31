import { useEffect, useState } from "react";
import { useI18n } from "../i18n";
import { formatDateTime, priceAge } from "../lib/date";
import { oldestPriceStamp, type StoredPriceStamp } from "../lib/priceFetchStamp";

function ageLabel(
  at: string,
  now: number,
  t: (key: "prices.ageSec" | "prices.ageMin" | "prices.ageHour" | "prices.ageDay", vars: { n: number }) => string,
): string {
  const age = priceAge(at, now);
  if (!age) return formatDateTime(at);
  if (age.unit === "sec") return t("prices.ageSec", { n: age.n });
  if (age.unit === "min") return t("prices.ageMin", { n: age.n });
  if (age.unit === "hour") return t("prices.ageHour", { n: age.n });
  return t("prices.ageDay", { n: age.n });
}

function StampRow({
  row,
  rows,
  now,
}: {
  row: StoredPriceStamp;
  rows: StoredPriceStamp[];
  now: number;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const hint = rows
    .map((item) =>
      t("prices.stampHint", {
        source: item.source,
        when: formatDateTime(item.at),
      }),
    )
    .join(" · ");
  return (
    <p
      className={`app-ok app-ok-stamp${open ? " is-tip" : ""}`}
      tabIndex={0}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {t("prices.lastUpdated", { when: ageLabel(row.at, now, t) })}
      <span className="app-ok-stamp-tip" role="tooltip">
        {hint}
      </span>
    </p>
  );
}

export function PriceStamp({
  stamp,
  stamps,
}: {
  stamp?: StoredPriceStamp | null;
  stamps?: StoredPriceStamp[];
}) {
  const { t } = useI18n();
  const rows = stamps && stamps.length > 0 ? stamps : stamp ? [stamp] : [];
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const oldest = oldestPriceStamp(rows);
  if (!oldest) {
    return <p className="app-ok app-ok-stamp">{t("prices.neverUpdated")}</p>;
  }
  return <StampRow row={oldest} rows={rows} now={now} />;
}
