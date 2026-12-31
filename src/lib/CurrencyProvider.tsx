import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useI18n, type MessageKey } from "../i18n";
import { errorMessage } from "./api";
import { PROFILE_CHANGED } from "./profilesApi";
import {
  fetchFxQuote,
  getAppCurrency,
  getDisplayCurrency,
  getFxEnabled,
  getFxIntervalMin,
  isFxInterval,
  setAppCurrency,
  setDisplayCurrency,
  setFxEnabled as persistFxEnabled,
  setFxIntervalMin as persistFxInterval,
  type FxIntervalMin,
} from "./settingsApi";
import {
  convertGrosze,
  formatMoney,
  isCurrency,
  parseMoney,
  type Currency,
} from "./money";

const STORAGE_KEY = "lego-warehouse-currency";
const DISPLAY_KEY = "lego-warehouse-display-currency";
const FX_KEY = "lego-warehouse-fx";
const FX_INTERVAL_KEY = "lego-warehouse-fx-interval";
const DEFAULT_FX_INTERVAL: FxIntervalMin = 60;

type CurrencyValue = {
  bookCurrency: Currency;
  displayCurrency: Currency;
  currency: Currency;
  fxEnabled: boolean;
  fxIntervalMin: FxIntervalMin;
  fxRate: number | null;
  fxDate: string | null;
  fxError: string | null;
  setFxError: (value: string | null) => void;
  setBookCurrency: (value: Currency) => void;
  setDisplayCurrency: (value: Currency) => void;
  setCurrency: (value: Currency) => void;
  setFxEnabled: (value: boolean) => void;
  setFxIntervalMin: (value: FxIntervalMin) => void;
  format: (grosze: number) => string;
  parse: (input: string) => number | string;
  field: (key: MessageKey) => string;
};

const CurrencyContext = createContext<CurrencyValue | null>(null);

function loadCached(key: string, fallback: Currency): Currency {
  const raw = localStorage.getItem(key);
  if (raw && isCurrency(raw)) return raw;
  return fallback;
}

function saveCached(key: string, value: string): void {
  localStorage.setItem(key, value);
}

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [bookCurrency, setBookState] = useState<Currency>(() => loadCached(STORAGE_KEY, "PLN"));
  const [displayCurrency, setDisplayState] = useState<Currency>(() =>
    loadCached(DISPLAY_KEY, loadCached(STORAGE_KEY, "PLN")),
  );
  const [fxEnabled, setFxState] = useState(() => localStorage.getItem(FX_KEY) === "1");
  const [fxIntervalMin, setFxIntervalState] = useState<FxIntervalMin>(() => {
    const raw = Number(localStorage.getItem(FX_INTERVAL_KEY));
    return isFxInterval(raw) ? raw : DEFAULT_FX_INTERVAL;
  });
  const [fxRate, setFxRate] = useState<number | null>(null);
  const [fxDate, setFxDate] = useState<string | null>(null);
  const [fxError, setFxError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    function reload() {
      Promise.all([getAppCurrency(), getDisplayCurrency(), getFxEnabled(), getFxIntervalMin()])
        .then(([book, display, fx, interval]) => {
          if (!alive) return;
          if (isCurrency(book)) {
            saveCached(STORAGE_KEY, book);
            setBookState(book);
          }
          if (isCurrency(display)) {
            saveCached(DISPLAY_KEY, display);
            setDisplayState(display);
          }
          saveCached(FX_KEY, fx ? "1" : "0");
          setFxState(fx);
          const minutes = isFxInterval(interval) ? interval : DEFAULT_FX_INTERVAL;
          saveCached(FX_INTERVAL_KEY, String(minutes));
          setFxIntervalState(minutes);
        })
        .catch(() => {
          /* browser without Tauri keeps cache */
        });
    }
    reload();
    window.addEventListener(PROFILE_CHANGED, reload);
    return () => {
      alive = false;
      window.removeEventListener(PROFILE_CHANGED, reload);
    };
  }, []);

  useEffect(() => {
    if (!fxEnabled || displayCurrency === bookCurrency) {
      setFxRate(1);
      setFxDate(null);
      setFxError(null);
      return;
    }
    let alive = true;
    const load = () => {
      fetchFxQuote(bookCurrency, displayCurrency)
        .then((quote) => {
          if (!alive) return;
          setFxRate(quote.rate);
          setFxDate(quote.date || null);
          setFxError(null);
        })
        .catch((err: unknown) => {
          if (!alive) return;
          setFxRate(null);
          setFxError(errorMessage(err));
        });
    };
    load();
    const id = window.setInterval(load, fxIntervalMin * 60_000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [fxEnabled, bookCurrency, displayCurrency, fxIntervalMin]);

  const setBookCurrency = useCallback((value: Currency) => {
    saveCached(STORAGE_KEY, value);
    setBookState(value);
    void setAppCurrency(value).catch(() => undefined);
  }, []);

  const setDisplay = useCallback((value: Currency) => {
    saveCached(DISPLAY_KEY, value);
    setDisplayState(value);
    void setDisplayCurrency(value).catch(() => undefined);
  }, []);

  const setCurrency = useCallback(
    (value: Currency) => {
      if (fxEnabled) {
        setDisplay(value);
        return;
      }
      setBookCurrency(value);
      setDisplay(value);
    },
    [fxEnabled, setBookCurrency, setDisplay],
  );

  const setFxEnabled = useCallback(
    (value: boolean) => {
      saveCached(FX_KEY, value ? "1" : "0");
      setFxState(value);
      void persistFxEnabled(value).catch(() => undefined);
      if (!value) setDisplay(bookCurrency);
    },
    [bookCurrency, setDisplay],
  );

  const setFxIntervalMin = useCallback((value: FxIntervalMin) => {
    saveCached(FX_INTERVAL_KEY, String(value));
    setFxIntervalState(value);
    void persistFxInterval(value).catch(() => undefined);
  }, []);

  const shown = fxEnabled ? displayCurrency : bookCurrency;
  const rateReady = fxEnabled && displayCurrency !== bookCurrency ? fxRate : 1;

  const value = useMemo<CurrencyValue>(
    () => ({
      bookCurrency,
      displayCurrency,
      currency: shown,
      fxEnabled,
      fxIntervalMin,
      fxRate,
      fxDate,
      fxError,
      setFxError,
      setBookCurrency,
      setDisplayCurrency: setDisplay,
      setCurrency,
      setFxEnabled,
      setFxIntervalMin,
      format: (grosze) => {
        if (rateReady != null && rateReady !== 1) {
          return formatMoney(convertGrosze(grosze, rateReady), shown);
        }
        return formatMoney(grosze, shown);
      },
      parse: (input) => {
        const parsed = parseMoney(input);
        if (typeof parsed !== "number") return parsed;
        if (rateReady != null && rateReady !== 1) {
          return convertGrosze(parsed, 1 / rateReady);
        }
        return parsed;
      },
      field: (key) => t(key, { currency: shown }),
    }),
    [
      bookCurrency,
      displayCurrency,
      shown,
      fxEnabled,
      fxIntervalMin,
      fxRate,
      fxDate,
      fxError,
      setFxError,
      setBookCurrency,
      setDisplay,
      setCurrency,
      setFxEnabled,
      setFxIntervalMin,
      rateReady,
      t,
    ],
  );

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

export function useMoney(): CurrencyValue {
  const ctx = useContext(CurrencyContext);
  if (!ctx) throw new Error("useMoney outside CurrencyProvider");
  return ctx;
}
