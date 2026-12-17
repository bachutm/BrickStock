export function locationLabel(row: { code?: string | null; name: string }): string {
  const code = row.code?.trim() ?? "";
  return code ? `${code} · ${row.name}` : row.name;
}
