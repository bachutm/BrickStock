function parseIsoDate(isoDate: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    throw new Error("Data musi mieć format RRRR-MM-DD");
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  const valid =
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
  if (!valid) {
    throw new Error("Data jest niepoprawna");
  }
  return { year, month, day };
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function toIsoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function addCalendarMonths(isoDate: string, months: number): string {
  const { year, month, day } = parseIsoDate(isoDate);
  const total = month - 1 + months;
  const nextYear = year + Math.floor(total / 12);
  const nextMonth = (total % 12) + 1;
  return toIsoDate(nextYear, nextMonth, Math.min(day, daysInMonth(nextYear, nextMonth)));
}

/** Data, od której mija 6 miesięcy od zakupu. */
export function vatFreeSaleDate(purchaseDate: string): string {
  return addCalendarMonths(purchaseDate, 6);
}

export function localIsoDate(now = new Date()): string {
  return toIsoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function halfYearPassed(purchaseDate: string, today = localIsoDate()): boolean {
  return today >= vatFreeSaleDate(purchaseDate);
}

export function formatDate(isoDate: string): string {
  const { year, month, day } = parseIsoDate(isoDate);
  const dd = String(day).padStart(2, "0");
  const mm = String(month).padStart(2, "0");
  return `${dd}.${mm}.${year}`;
}


export function formatClock(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function priceAge(
  value: string,
  now = Date.now(),
): { unit: "sec" | "min" | "hour" | "day"; n: number } | null {
  const trimmed = value.trim();
  const withT = trimmed.includes("T") ? trimmed : trimmed.replace(" ", "T");
  const iso =
    withT.endsWith("Z") || /[+-]\d{2}:\d{2}$/.test(withT) ? withT : `${withT}Z`;
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return null;
  const sec = Math.max(0, Math.floor((now - at) / 1000));
  if (sec < 60) return { unit: "sec", n: sec };
  const min = Math.floor(sec / 60);
  if (min < 60) return { unit: "min", n: min };
  const hour = Math.floor(min / 60);
  if (hour < 24) return { unit: "hour", n: hour };
  return { unit: "day", n: Math.floor(hour / 24) };
}

/** ISO albo `YYYY-MM-DD HH:MM:SS` (SQLite UTC) → lokalny `DD.MM.RRRR HH:MM`. */
export function formatDateTime(value: string): string {
  const trimmed = value.trim();
  const withT = trimmed.includes("T") ? trimmed : trimmed.replace(" ", "T");
  const iso =
    withT.endsWith("Z") || /[+-]\d{2}:\d{2}$/.test(withT) ? withT : `${withT}Z`;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return trimmed;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
