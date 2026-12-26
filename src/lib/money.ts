export const CURRENCIES = ["PLN", "EUR", "USD", "GBP", "CZK"] as const;

export type Currency = (typeof CURRENCIES)[number];

const SUFFIX: Record<Currency, string> = {
  PLN: "zł",
  EUR: "€",
  USD: "$",
  GBP: "£",
  CZK: "Kč",
};

/** Max 99 999 999,99 — dłuższe wartości wieszają UI przy formatowaniu. */
export const MAX_MONEY_GROSZE = 9_999_999_999;
export const MONEY_INPUT_MAX_LEN = 14;

export function isCurrency(value: string): value is Currency {
  return (CURRENCIES as readonly string[]).includes(value);
}

function stripCurrencyWords(value: string): string {
  return value
    .replace(/[€$£]/g, "")
    .replace(/złotych|złoty|zł|zlotych|zloty|kč|kc|pln|eur|usd|gbp|czk/gi, "");
}

export function limitMoneyDraft(value: string): string {
  const cleaned = stripCurrencyWords(value).replace(/\s+$/g, "");
  return cleaned.length > MONEY_INPUT_MAX_LEN ? cleaned.slice(0, MONEY_INPUT_MAX_LEN) : cleaned;
}

export function currencySuffix(currency: Currency): string {
  return SUFFIX[currency];
}

/** Przelicza grosze kursem (1 jednostka from = rate jednostek to). */
export function convertGrosze(grosze: number, rate: number): number {
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new Error("Kurs musi być dodatni");
  }
  return Math.round(grosze * rate);
}

export function formatMoney(grosze: number, currency: Currency = "PLN"): string {
  if (!Number.isSafeInteger(grosze)) {
    throw new Error("Kwota musi być liczbą całkowitą groszy");
  }
  const sign = grosze < 0 ? "-" : "";
  const abs = Math.abs(grosze);
  const major = Math.floor(abs / 100);
  const minor = abs % 100;
  const grouped = major.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${sign}${grouped},${minor.toString().padStart(2, "0")} ${SUFFIX[currency]}`;
}

/** Parsuje „12,50”, „12.50”, „1 234,56 zł”, „10 EUR” do groszy. */
export function parseMoney(input: string): number | string {
  const cleaned = stripCurrencyWords(input)
    .replace(/\s/g, "")
    .replace(/\.+$/g, "");
  if (!cleaned) {
    return "err.amountRequired";
  }
  if (cleaned.length > MONEY_INPUT_MAX_LEN) {
    return "err.amountRange";
  }
  const normalized = cleaned.includes(",")
    ? cleaned.replace(/\./g, "").replace(",", ".")
    : cleaned;
  if (normalized.startsWith("-")) {
    return "err.amountRange";
  }
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    return "err.amountFormat";
  }
  const [whole, fraction = ""] = normalized.split(".");
  if (whole.length > 8) {
    return "err.amountRange";
  }
  const major = Number(whole);
  if (!Number.isSafeInteger(major) || major > 99_999_999) {
    return "err.amountRange";
  }
  const minor = Number((fraction + "00").slice(0, 2));
  const grosze = major * 100 + minor;
  if (grosze > MAX_MONEY_GROSZE) {
    return "err.amountRange";
  }
  return grosze;
}

/** Ta sama metoda co `allocate_extra_grosze` w Rust. Suma = extra. */
export function allocateExtra(bases: number[], extra: number): number[] {
  const n = bases.length;
  if (n === 0 || extra <= 0) return bases.map(() => 0);
  const sum = bases.reduce((acc, value) => acc + value, 0);
  if (sum === 0) {
    const each = Math.floor(extra / n);
    const out = bases.map(() => each);
    let left = extra - each * n;
    for (let i = 0; left > 0; i += 1, left -= 1) out[i] += 1;
    return out;
  }
  const out = bases.map((base) => Math.floor((extra * base) / sum));
  let left = extra - out.reduce((acc, value) => acc + value, 0);
  const order = bases
    .map((base, index) => ({ index, rem: (extra * base) % sum }))
    .sort((a, b) => b.rem - a.rem || a.index - b.index);
  for (let i = 0; left > 0; i += 1, left -= 1) out[order[i % n].index] += 1;
  return out;
}

/** @deprecated use formatMoney */
export function formatPln(grosze: number, currency: Currency = "PLN"): string {
  return formatMoney(grosze, currency);
}

/** @deprecated use parseMoney */
export function parsePln(input: string): number | string {
  return parseMoney(input);
}
