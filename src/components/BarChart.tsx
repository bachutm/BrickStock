export function BarChart({
  rows,
  format,
}: {
  rows: Array<{ label: string; value: number }>;
  format: (value: number) => string;
}) {
  const max = Math.max(1, ...rows.map((row) => Math.abs(row.value)));
  return (
    <div className="mx-auto flex h-20 w-full max-w-xl items-end justify-center gap-1">
      {rows.map((row) => (
        <div key={row.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
          <div
            className="w-full rounded-t bg-[var(--accent)]"
            style={{
              height: `${row.value === 0 ? 3 : Math.max(6, Math.round((Math.abs(row.value) / max) * 56))}px`,
              opacity: row.value < 0 ? 0.55 : 1,
            }}
            title={`${row.label}: ${format(row.value)}`}
          />
          <span className="app-muted w-full truncate text-center text-xs">{row.label}</span>
        </div>
      ))}
    </div>
  );
}
