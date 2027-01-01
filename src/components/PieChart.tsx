const COLORS = ["#0a84ff", "#30d158", "#ff9f0a", "#ff453a", "#bf5af2", "#64d2ff", "#ffd60a", "#ac8e68"];

export function PieChart({
  rows,
  format,
}: {
  rows: Array<{ label: string; value: number }>;
  format: (value: number) => string;
}) {
  const total = rows.reduce((sum, row) => sum + Math.max(0, row.value), 0);
  let angle = -Math.PI / 2;
  const slices = rows
    .filter((row) => row.value > 0)
    .map((row, index) => {
      const sweep = total > 0 ? (row.value / total) * Math.PI * 2 : 0;
      const start = angle;
      angle += sweep;
      const large = sweep > Math.PI ? 1 : 0;
      const x1 = 50 + 40 * Math.cos(start);
      const y1 = 50 + 40 * Math.sin(start);
      const x2 = 50 + 40 * Math.cos(start + sweep);
      const y2 = 50 + 40 * Math.sin(start + sweep);
      return {
        ...row,
        color: COLORS[index % COLORS.length],
        d: `M50 50 L${x1} ${y1} A40 40 0 ${large} 1 ${x2} ${y2} Z`,
      };
    });

  return (
    <div className="mx-auto flex w-full max-w-full flex-col items-center justify-center gap-3 sm:flex-row sm:items-center">
      <svg viewBox="0 0 100 100" className="h-44 w-44 shrink-0" role="img">
        {slices.length === 0 ? (
          <circle cx="50" cy="50" r="40" fill="var(--surface-2)" />
        ) : slices.length === 1 ? (
          <circle cx="50" cy="50" r="40" fill={slices[0]!.color} />
        ) : (
          slices.map((slice) => <path key={slice.label} d={slice.d} fill={slice.color} />)
        )}
      </svg>
      <ul className={`pie-legend min-w-0 flex-1 text-sm${rows.length > 2 ? " is-split" : ""}`}>
        {rows.map((row, index) => (
          <li key={row.label} className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ background: COLORS[index % COLORS.length] }}
              />
              <span className="truncate">{row.label}</span>
            </span>
            <span className="shrink-0">{format(row.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
