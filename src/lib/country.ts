export type Country = { code: string; name: string };

export const COUNTRIES: Country[] = [
  { code: "PL", name: "Polska" },
  { code: "DE", name: "Deutschland" },
  { code: "CZ", name: "Česko" },
  { code: "SK", name: "Slovensko" },
  { code: "UA", name: "Україна" },
  { code: "LT", name: "Lietuva" },
  { code: "LV", name: "Latvija" },
  { code: "EE", name: "Eesti" },
  { code: "AT", name: "Österreich" },
  { code: "HU", name: "Magyarország" },
  { code: "RO", name: "România" },
  { code: "BG", name: "България" },
  { code: "NL", name: "Nederland" },
  { code: "BE", name: "België" },
  { code: "FR", name: "France" },
  { code: "IT", name: "Italia" },
  { code: "ES", name: "España" },
  { code: "PT", name: "Portugal" },
  { code: "GB", name: "United Kingdom" },
  { code: "IE", name: "Ireland" },
  { code: "SE", name: "Sverige" },
  { code: "DK", name: "Danmark" },
  { code: "NO", name: "Norge" },
  { code: "FI", name: "Suomi" },
  { code: "CH", name: "Schweiz" },
  { code: "US", name: "United States" },
  { code: "CA", name: "Canada" },
];

export function countryFlagEmoji(code: string | null | undefined): string {
  const cc = (code ?? "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc)) return "";
  return String.fromCodePoint(...[...cc].map((ch) => 127397 + ch.charCodeAt(0)));
}

export function countryName(code: string | null | undefined): string {
  const cc = (code ?? "").trim().toUpperCase();
  return COUNTRIES.find((row) => row.code === cc)?.name ?? cc;
}
