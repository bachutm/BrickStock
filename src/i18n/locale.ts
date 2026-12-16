export const LOCALES = ["pl", "en", "de"] as const;

export type Locale = (typeof LOCALES)[number];

const STORAGE_KEY = "lego-warehouse-locale";

export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}

export function loadLocale(): Locale {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored && isLocale(stored)) return stored;
  const nav = navigator.language.slice(0, 2).toLowerCase();
  if (isLocale(nav)) return nav;
  return "pl";
}

export function saveLocale(locale: Locale): void {
  localStorage.setItem(STORAGE_KEY, locale);
  document.documentElement.lang = locale;
}

export function localeLabel(locale: Locale): string {
  switch (locale) {
    case "en":
      return "English";
    case "de":
      return "Deutsch";
    default:
      return "Polski";
  }
}
