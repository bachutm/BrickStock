import { discountPct, formatDiscountPct } from "../types/product";

type Props = {
  target: number | null;
  bl: number | null;
  bo: number | null;
  blLabel: string;
  boLabel: string;
};

function meterWidth(price: number | null, target: number | null): number {
  if (price == null || target == null || target <= 0) return 0;
  return Math.max(4, Math.min(100, Math.round((price / target) * 100)));
}

export function DealPriceBars({ target, bl, bo, blLabel, boLabel }: Props) {
  const blPct = discountPct(bl, target);
  const boPct = discountPct(bo, target);
  const best = [blPct, boPct].filter((v): v is number => v != null).sort((a, b) => b - a)[0];
  return (
    <div className="deal-pct">
      <span className="deal-pct-hero">{best != null ? formatDiscountPct(best) : "—"}</span>
      <span className="deal-pct-lines">
        {blPct != null ? (
          <span className="deal-pct-line">
            <span className="deal-pct-meter" style={{ width: `${meterWidth(bl, target)}%` }} />
            {blLabel} {formatDiscountPct(blPct)}
          </span>
        ) : null}
        {boPct != null ? (
          <span className="deal-pct-line">
            <span
              className="deal-pct-meter deal-pct-meter-bo"
              style={{ width: `${meterWidth(bo, target)}%` }}
            />
            {boLabel} {formatDiscountPct(boPct)}
          </span>
        ) : null}
      </span>
    </div>
  );
}
