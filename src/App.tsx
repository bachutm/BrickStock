import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AccountingPage } from "./features/accounting/AccountingPage";
import { HistoryPage } from "./features/history/HistoryPage";
import { LocationsPage } from "./features/locations/LocationsPage";
import { ProfilePage } from "./features/profile/ProfilePage";
import { ReceiptPage } from "./features/receipts/ReceiptPage";
import { ReportsPage } from "./features/reports/ReportsPage";
import { CustomersPage } from "./features/customers/CustomersPage";
import { SalesPage } from "./features/sales/SalesPage";
import { BrickLinkPage } from "./features/bricklink/BrickLinkPage";
import { SettingsPage } from "./features/settings/SettingsPage";
import { FirstWarehouseGate } from "./features/setup/FirstWarehouseGate";
import { ProfileGate } from "./features/profiles/ProfileGate";
import { ProfileMenu } from "./features/profiles/ProfileMenu";
import { warehouseViewKey } from "./features/profiles/profileSession";
import { activeProfile, closeProfile, PROFILE_CHANGED, type ProfileSummary } from "./lib/profilesApi";
import { markSkipAutoDashboard, saveLastProfileId } from "./lib/autoDashboardPrefs";
import { StockPage } from "./features/stock/StockPage";
import { StocktakePage } from "./features/stocktake/StocktakePage";
import { ValuationPage } from "./features/valuation/ValuationPage";
import { WishlistPage } from "./features/wishlist/WishlistPage";
import { StatusOk } from "./components/StatusOk";
import { WarehousePreviewHost } from "./components/WarehousePreviewHost";
import { errorMessage } from "./lib/api";
import { formatClock, formatDate, halfYearPassed } from "./lib/date";
import { openVatSaleInstances, type VatSaleBucket } from "./lib/vatSaleFocus";
import { openWishlistDeals } from "./lib/wishlistDealFocus";
import { locationLabel } from "./lib/locationLabel";
import { listLocations } from "./lib/locationsApi";
import type { Location } from "./types/location";
import { useMoney } from "./lib/CurrencyProvider";
import { DATA_CHANGED, notifyDataChanged } from "./lib/dataEvents";
import { pushPhoneSaleCode } from "./lib/phoneSaleCode";
import { greetingKey, loadDisplayName, saveDisplayName, subscribeDisplayName } from "./lib/displayName";
import { createAutoBackup } from "./lib/backupApi";
import { listInventory } from "./lib/inventoryApi";
import { loadLaunchFetch } from "./lib/launchFetchPrefs";
import { applyWindowMode, loadWindowMode } from "./lib/windowMode";
import { listWishlist } from "./lib/productsApi";
import { getAccountingConfig } from "./lib/accountingApi";
import { loadNavAutoClose } from "./lib/navPrefs";
import { loadWantedBlUsed, loadWantedBoUsed } from "./lib/wantedPrefs";
import { pricesAreStale } from "./lib/priceFetchStamp";
import {
  loadPriceRefreshInterval,
  subscribePriceRefresh,
  type PriceRefreshInterval,
} from "./lib/priceRefreshPrefs";
import {
  loadAccountProbeInterval,
  subscribeAccountProbeInterval,
  type AccountProbeInterval,
} from "./lib/accountProbePrefs";
import { runAccountProbe } from "./lib/accountProbe";
import {
  fetchCustomerChart,
  fetchDashboardStats,
  type CustomerChart,
} from "./lib/reportsApi";
import { CustomerChartList } from "./components/CustomerChartList";
import { FinanceStats } from "./components/FinanceStats";
import {
  connectedAccountsStatus,
  fetchCatalogPhotosForSkus,
  fetchImportMinifigSkus,
  refreshInventoryPrices,
  refreshInventoryPricesBrickowl,
  refreshWantedPrices,
  refreshWantedPricesBrickowl,
  savePriceCorrection,
  type ConnectedAccountsStatus,
  type PriceChangeLine,
} from "./lib/settingsApi";
import { isWantedDeal, quotedMarketGrosze, type Product } from "./types/product";
import { DealPriceBars } from "./components/DealPriceBars";
import { LegoBrick } from "./components/LegoBrick";
import { GithubUpdateDock } from "./components/GithubUpdateDock";
import { useConfirm } from "./components/ConfirmDialog";
import { hideAppSplash, SplashScreen } from "./components/SplashScreen";
import { InfoHover } from "./components/InfoHover";
import { PinnedSelect } from "./components/PinnedSelect";
import { ApiQuotaBar } from "./components/ApiQuotaBar";
import { SidebarFooter } from "./components/SidebarFooter";
import { subscribeApiProgress, type ApiProgress } from "./lib/apiProgress";
import { setDownloadHiddenToPanel } from "./lib/downloadUi";
import {
  enqueueFetchBatch,
  subscribeFetchQueue,
  type FetchQueueState,
} from "./lib/fetchQueue";
import {
  formatResetsIn,
  getApiQuotaStatus,
  getApiQuotaQueue,
  clearApiQuotaQueue,
  isQuotaBlocked,
  worstQuota,
  type QuotaStatus,
} from "./lib/apiQuota";
import { setQuotaCapAsker } from "./lib/apiQuotaGuard";
import { useI18n, type MessageKey } from "./i18n";
import {
  applyTheme,
  loadThemePreference,
  resolveTheme,
  saveThemePreference,
  type ThemePreference,
} from "./lib/theme";
import {
  applyUiScale,
  loadUiScale,
  saveUiScale,
  subscribeUiScale,
  type UiScale,
} from "./lib/uiScale";
import type { DashboardStats } from "./types/reports";

const NAV = [
  { id: "dashboard", labelKey: "nav.dashboard" },
  { id: "receipts", labelKey: "nav.receipts" },
  { id: "stock", labelKey: "nav.stock" },
  { id: "stocktake", labelKey: "nav.stocktake" },
  { id: "locations", labelKey: "nav.locations" },
  { id: "wishlist", labelKey: "nav.wishlist" },
  { id: "sales", labelKey: "nav.sales" },
  { id: "valuation", labelKey: "nav.valuation" },
  { id: "customers", labelKey: "nav.customers" },
  { id: "bricklink", labelKey: "nav.bricklink" },
  { id: "reports", labelKey: "nav.reports" },
  { id: "history", labelKey: "nav.history" },
  { id: "accounting", labelKey: "nav.accounting" },
  { id: "settings", labelKey: "nav.settings" },
  { id: "profile", labelKey: "nav.profile" },
] as const satisfies ReadonlyArray<{ id: string; labelKey: MessageKey }>;

type ViewId = (typeof NAV)[number]["id"];

function todayIso(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function openProfileSession(next: ProfileSummary, setProfile: (profile: ProfileSummary) => void) {
  const name = next.name.trim();
  if (name && name !== "Domyślny") saveDisplayName(name);
  saveLastProfileId(next.id);
  setProfile(next);
}

export default function App() {
  const [profile, setProfile] = useState<ProfileSummary | null>(null);
  const handleProfileOpened = useCallback((next: ProfileSummary) => {
    openProfileSession(next, setProfile);
  }, []);
  if (!profile) {
    return <ProfileGate onOpened={handleProfileOpened} />;
  }
  return (
    <WarehouseApp
      key={warehouseViewKey(profile.id)}
      profile={profile}
      onProfileOpened={handleProfileOpened}
      onSwitchProfile={() => {
        markSkipAutoDashboard();
        void closeProfile().finally(() => setProfile(null));
      }}
    />
  );
}

function WarehouseApp({
  profile,
  onProfileOpened,
  onSwitchProfile,
}: {
  profile: ProfileSummary;
  onProfileOpened: (profile: ProfileSummary) => void;
  onSwitchProfile: () => void;
}) {
  const { t } = useI18n();
  const { confirm, dialog } = useConfirm();
  const quittingRef = useRef(false);
  const [view, setView] = useState<ViewId>("dashboard");
  const [tabs, setTabs] = useState<ViewId[]>(["dashboard"]);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [dashBare, setDashBare] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [priceAlerts, setPriceAlerts] = useState<Product[]>([]);
  const [wishlistCount, setWishlistCount] = useState(0);
  const [priceRefreshing, setPriceRefreshing] = useState(false);
  const [priceProgress, setPriceProgress] = useState<ApiProgress | null>(null);
  const [fetchQueue, setFetchQueue] = useState<FetchQueueState>({
    current: null,
    pending: [],
    cancelling: false,
  });
  const [quotaRows, setQuotaRows] = useState<QuotaStatus[]>([]);
  const [quotaAccounts, setQuotaAccounts] = useState<ConnectedAccountsStatus | null>(null);
  const [quotaHint, setQuotaHint] = useState<QuotaStatus | null>(null);
  const [quotaHintHidden, setQuotaHintHidden] = useState(false);
  const [needsWarehouse, setNeedsWarehouse] = useState<boolean | null>(null);
  const [gateError, setGateError] = useState<string | null>(null);
  const [warehouseOpen, setWarehouseOpen] = useState(false);
  const [salesOpen, setSalesOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [financeOpen, setFinanceOpen] = useState(false);
  const [accountingOn, setAccountingOn] = useState(false);
  const [themePref, setThemePref] = useState<ThemePreference>(() => loadThemePreference());
  const [uiScale, setUiScale] = useState<UiScale>(() => loadUiScale());
  const [priceInterval, setPriceInterval] = useState<PriceRefreshInterval>(
    () => loadPriceRefreshInterval(),
  );
  const [probeInterval, setProbeInterval] = useState<AccountProbeInterval>(
    () => loadAccountProbeInterval(),
  );
  const [now, setNow] = useState(() => new Date());
  const current = NAV.find((item) => item.id === view) ?? NAV[0];
  const currentLabel = t(current.labelKey);
  const historyRef = useRef<ViewId[]>([]);
  const closedTabsRef = useRef<ViewId[]>([]);
  const viewRef = useRef(view);
  const tabsRef = useRef(tabs);
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; id: ViewId } | null>(null);
  const [profileHub, setProfileHub] = useState(false);
  viewRef.current = view;
  tabsRef.current = tabs;

  const activateView = useCallback((id: ViewId) => {
    setView((currentView) => {
      if (currentView !== id) {
        historyRef.current = [...historyRef.current, currentView].slice(-30);
      }
      return id;
    });
  }, []);

  useEffect(() => {
    notifyDataChanged();
  }, [view]);

  useEffect(() => {
    function refreshProfile() {
      void activeProfile()
        .then((next) => {
          if (next && next.id === profile.id) onProfileOpened(next);
        })
        .catch(() => {});
    }
    window.addEventListener(PROFILE_CHANGED, refreshProfile);
    return () => window.removeEventListener(PROFILE_CHANGED, refreshProfile);
  }, [profile.id, onProfileOpened]);

  const openTab = useCallback(
    (id: ViewId) => {
      setTabs((open) => (open.includes(id) ? open : [...open, id]));
      activateView(id);
    },
    [activateView],
  );

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let dead = false;
    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen<string>("phone-sale-code", (event) => {
        const code = typeof event.payload === "string" ? event.payload.trim() : "";
        if (!code) return;
        setSalesOpen(true);
        openTab("sales");
        pushPhoneSaleCode(code);
      }).then((fn) => {
        if (dead) fn();
        else unlisten = fn;
      }),
    );
    return () => {
      dead = true;
      unlisten?.();
    };
  }, [openTab]);

  const closeOtherTabs = useCallback(() => {
    setTabs((open) => {
      const closing = open.filter(
        (tab): tab is Exclude<ViewId, "dashboard"> => tab !== "dashboard",
      );
      if (closing.length === 0) return open;
      const closed = new Set<ViewId>(closing);
      closedTabsRef.current = [
        ...closing,
        ...closedTabsRef.current.filter((tab) => !closed.has(tab)),
      ].slice(0, 20);
      return ["dashboard"];
    });
    setView("dashboard");
  }, []);

  const closeTab = useCallback((id: ViewId) => {
    if (id === "dashboard") return;
    setTabs((open) => {
      if (open.includes(id)) {
        closedTabsRef.current = [id, ...closedTabsRef.current.filter((tab) => tab !== id)].slice(
          0,
          20,
        );
      }
      const next = open.filter((tab) => tab !== id);
      setView((active) => {
        if (active !== id) return active;
        return next[next.length - 1] ?? "dashboard";
      });
      return next;
    });
  }, []);

  const closeTabsDirection = useCallback(
    (id: ViewId, side: "left" | "right") => {
      const open = tabsRef.current;
      const index = open.indexOf(id);
      if (index < 0) return;
      const targets =
        side === "left" ? open.slice(0, index) : open.slice(index + 1);
      for (const tab of targets) closeTab(tab);
    },
    [closeTab],
  );

  const restoreClosedTab = useCallback(() => {
    const next = closedTabsRef.current.find((id) => !tabsRef.current.includes(id));
    if (!next) return;
    closedTabsRef.current = closedTabsRef.current.filter((id) => id !== next);
    openTab(next);
  }, [openTab]);

  const goBack = useCallback(() => {
    const open = tabsRef.current;
    const currentView = viewRef.current;
    const hist = historyRef.current;
    while (hist.length > 0) {
      const prev = hist.pop();
      if (prev && prev !== currentView && open.includes(prev)) {
        historyRef.current = hist;
        setView(prev);
        return;
      }
    }
  }, []);

  const WAREHOUSE_IDS = ["receipts", "stock", "stocktake", "locations", "wishlist"] as const;
  const SALES_IDS = ["sales", "valuation", "customers"] as const;
  const ADMIN_IDS = ["reports", "history", "settings"] as const;
  const FINANCE_IDS = ["accounting"] as const;
  const FOOTER_IDS = ["profile"] as const;
  const grouped = new Set<ViewId>([
    ...WAREHOUSE_IDS,
    ...SALES_IDS,
    "bricklink",
    ...ADMIN_IDS,
    ...FINANCE_IDS,
    ...FOOTER_IDS,
  ]);
  const mainNav = NAV.filter((item) => !grouped.has(item.id));
  const warehouseNav = NAV.filter((item) =>
    (WAREHOUSE_IDS as readonly ViewId[]).includes(item.id),
  );
  const salesNav = NAV.filter((item) => (SALES_IDS as readonly ViewId[]).includes(item.id));
  const adminNav = NAV.filter((item) => (ADMIN_IDS as readonly ViewId[]).includes(item.id));
  const financeNav = NAV.filter((item) => (FINANCE_IDS as readonly ViewId[]).includes(item.id));

  function toggleGroup(which: "warehouse" | "sales" | "admin" | "finance") {
    const auto = loadNavAutoClose();
    const next = {
      warehouse: which === "warehouse" ? !warehouseOpen : warehouseOpen,
      sales: which === "sales" ? !salesOpen : salesOpen,
      admin: which === "admin" ? !adminOpen : adminOpen,
      finance: which === "finance" ? !financeOpen : financeOpen,
    };
    if (auto) {
      if (which === "warehouse") {
        next.sales = false;
        next.admin = false;
        next.finance = false;
        next.warehouse = !warehouseOpen;
      } else if (which === "sales") {
        next.warehouse = false;
        next.admin = false;
        next.finance = false;
        next.sales = !salesOpen;
      } else if (which === "admin") {
        next.warehouse = false;
        next.sales = false;
        next.finance = false;
        next.admin = !adminOpen;
      } else {
        next.warehouse = false;
        next.sales = false;
        next.admin = false;
        next.finance = !financeOpen;
      }
    }
    setWarehouseOpen(next.warehouse);
    setSalesOpen(next.sales);
    setAdminOpen(next.admin);
    setFinanceOpen(next.finance);
  }

  const refreshWarehouseGate = useCallback(async () => {
    try {
      const locations = await listLocations();
      setNeedsWarehouse(locations.length === 0);
      setGateError(null);
    } catch (err) {
      setGateError(errorMessage(err));
      setNeedsWarehouse(false);
    }
  }, []);

  useEffect(() => {
    void refreshWarehouseGate();
  }, [refreshWarehouseGate]);

  useEffect(() => {
    let alive = true;
    function refreshAccounting() {
      getAccountingConfig()
        .then((cfg) => {
          if (alive) setAccountingOn(cfg.originPl && cfg.accountingEnabled);
        })
        .catch(() => {
          if (alive) setAccountingOn(false);
        });
    }
    refreshAccounting();
    window.addEventListener(DATA_CHANGED, refreshAccounting);
    return () => {
      alive = false;
      window.removeEventListener(DATA_CHANGED, refreshAccounting);
    };
  }, [needsWarehouse]);

  useEffect(() => {
    if (accountingOn) return;
    setTabs((open) => open.filter((tab) => tab !== "accounting"));
    if (view === "accounting") setView("dashboard");
  }, [accountingOn, view]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!tabMenu) return;
    function dismiss() {
      setTabMenu(null);
    }
    window.addEventListener("click", dismiss);
    window.addEventListener("scroll", dismiss, true);
    return () => {
      window.removeEventListener("click", dismiss);
      window.removeEventListener("scroll", dismiss, true);
    };
  }, [tabMenu]);

  useEffect(() => {
    applyUiScale(uiScale);
    const onResize = () => applyUiScale(loadUiScale());
    window.addEventListener("resize", onResize);
    const unsub = subscribeUiScale(setUiScale);
    return () => {
      window.removeEventListener("resize", onResize);
      unsub();
    };
  }, [uiScale]);

  useEffect(() => subscribeApiProgress(setPriceProgress), []);
  useEffect(() => subscribeFetchQueue(setFetchQueue), []);
  useEffect(() => {
    if (needsWarehouse !== false) return;
    let alive = true;
    async function refreshQuota() {
      try {
        const [rows, accounts] = await Promise.all([
          getApiQuotaStatus(),
          connectedAccountsStatus(),
        ]);
        if (!alive) return;
        setQuotaRows(rows);
        setQuotaAccounts(accounts);
        setQuotaHint(worstQuota(rows));
      } catch {
        if (alive) setQuotaHint(null);
      }
    }
    void refreshQuota();
    const timer = window.setInterval(() => void refreshQuota(), 5_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [needsWarehouse, priceProgress, fetchQueue.current?.id]);
  const apiBusy = Boolean(
    priceProgress || priceRefreshing || fetchQueue.current || fetchQueue.pending.length > 0,
  );
  useEffect(() => {
    if (!apiBusy) setDownloadHiddenToPanel(false);
  }, [apiBusy]);

  useEffect(() => {
    function isTyping(target: EventTarget | null): boolean {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
      return target.isContentEditable || Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
    }
    function onKey(event: KeyboardEvent) {
      if (event.altKey && event.code === "KeyH" && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        if (isTyping(event.target)) return;
        event.preventDefault();
        if (viewRef.current !== "dashboard") {
          openTab("dashboard");
          setDashBare(true);
          return;
        }
        setDashBare((open) => !open);
        return;
      }
      if (event.altKey && event.code === "KeyW" && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        closeTab(viewRef.current);
        return;
      }
      if (event.altKey && event.code === "KeyQ" && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        closeOtherTabs();
        return;
      }
      const browserBack =
        event.key === "BrowserBack" ||
        event.key === "GoBack" ||
        (event.altKey && event.code === "ArrowLeft" && !event.ctrlKey && !event.metaKey);
      const backspace =
        event.key === "Backspace" && !event.altKey && !event.ctrlKey && !event.metaKey;
      if (!browserBack && !backspace) return;
      if ((backspace || event.code === "ArrowLeft") && isTyping(event.target)) return;
      event.preventDefault();
      goBack();
    }
    function onMouseBack(event: MouseEvent) {
      if (event.button !== 3) return;
      event.preventDefault();
      if (event.type === "mouseup") goBack();
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onMouseBack, true);
    window.addEventListener("mouseup", onMouseBack, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onMouseBack, true);
      window.removeEventListener("mouseup", onMouseBack, true);
    };
  }, [closeOtherTabs, closeTab, goBack, openTab]);

  useEffect(() => {
    void applyWindowMode(loadWindowMode());
  }, []);

  useEffect(() => {
    function onThemeReset() {
      setThemePref("auto");
    }
    window.addEventListener("lego-warehouse-theme-reset", onThemeReset);
    return () => window.removeEventListener("lego-warehouse-theme-reset", onThemeReset);
  }, []);

  useEffect(() => {
    applyTheme(resolveTheme(themePref));
    saveThemePreference(themePref);
    if (themePref !== "auto") return;
    const id = window.setInterval(() => {
      applyTheme(resolveTheme("auto"));
    }, 60_000);
    return () => window.clearInterval(id);
  }, [themePref]);

  useEffect(() => {
    let alive = true;
    function refreshStats() {
      fetchDashboardStats()
        .then((data) => {
          if (!alive) return;
          setStats(data);
          setStatsError(null);
        })
        .catch((err: unknown) => {
          if (!alive) return;
          setStats(null);
          setStatsError(errorMessage(err));
        });
    }
    async function refreshAlerts() {
      try {
        const wanted = await listWishlist();
        if (!alive) return;
        setWishlistCount(wanted.length);
        setPriceAlerts(wanted.filter(isWantedDeal));
      } catch {
        // keep cached alerts
      }
    }
    if (view === "dashboard") {
      refreshStats();
      void refreshAlerts();
    }
    function onData() {
      refreshStats();
      void refreshAlerts();
    }
    window.addEventListener(DATA_CHANGED, onData);
    return () => {
      alive = false;
      window.removeEventListener(DATA_CHANGED, onData);
    };
  }, [view]);

  useEffect(() => subscribePriceRefresh(() => setPriceInterval(loadPriceRefreshInterval())), []);
  useEffect(
    () => subscribeAccountProbeInterval(() => setProbeInterval(loadAccountProbeInterval())),
    [],
  );

  useEffect(() => {
    if (needsWarehouse !== false) return;
    void runAccountProbe();
    if (probeInterval <= 0) return;
    const id = window.setInterval(() => {
      void runAccountProbe();
    }, probeInterval * 60_000);
    return () => window.clearInterval(id);
  }, [needsWarehouse, probeInterval]);

  useEffect(() => {
    setQuotaCapAsker(async (hit) => {
      const choice = await confirm({
        title: t("api.capTitle"),
        message: t("api.capAsk", {
          provider: hit.provider,
          count: hit.count,
          cap: hit.cap,
          pct: hit.capPct,
        }),
        confirmLabel: t("api.capContinue"),
        altLabel: t("api.capQueue"),
        cancelLabel: t("common.cancel"),
        danger: false,
      });
      if (choice === true) return "continue";
      if (choice === "skip") return "queue";
      return "cancel";
    });
    return () => setQuotaCapAsker(null);
  }, [confirm, t]);

  useEffect(() => {
    if (needsWarehouse !== false) return;
    let alive = true;
    const launch = loadLaunchFetch();
    async function loadAlerts() {
      const wanted = await listWishlist();
      if (!alive) return;
      setWishlistCount(wanted.length);
      setPriceAlerts(wanted.filter(isWantedDeal));
    }
    async function priceProvidersBlocked(): Promise<boolean> {
      try {
        const [accounts, quotas] = await Promise.all([
          connectedAccountsStatus(),
          getApiQuotaStatus(),
        ]);
        const providers: Array<"bricklink" | "brickowl"> = [];
        if (accounts.bricklink.connected) providers.push("bricklink");
        if (accounts.brickowl.connected) providers.push("brickowl");
        if (providers.length === 0) return true;
        return isQuotaBlocked(quotas, providers);
      } catch {
        return false;
      }
    }
    async function fetchPrices(includeInventory: boolean) {
      if (await priceProvidersBlocked()) {
        try {
          const rows = await getApiQuotaStatus();
          if (alive) {
            setQuotaHint(worstQuota(rows));
            setQuotaHintHidden(false);
          }
        } catch {
          /* ignore */
        }
        return;
      }
      setPriceRefreshing(true);
      try {
        await enqueueFetchBatch([
          {
            kind: "prices",
            label: "BrickLink / BrickOwl",
            run: async () => {
              const accounts = await connectedAccountsStatus();
              if (!alive) return;
              const changes: PriceChangeLine[] = [];
              if (accounts.bricklink.connected) {
                const wanted = await refreshWantedPrices(loadWantedBlUsed());
                changes.push(...(wanted.changes ?? []));
                if (includeInventory) {
                  const stock = await refreshInventoryPrices();
                  changes.push(...(stock.changes ?? []));
                }
              }
              if (!alive) return;
              if (accounts.brickowl.connected) {
                const wanted = await refreshWantedPricesBrickowl(loadWantedBoUsed());
                changes.push(...(wanted.changes ?? []));
                if (includeInventory) {
                  const stock = await refreshInventoryPricesBrickowl();
                  changes.push(...(stock.changes ?? []));
                }
              }
              const unique = new Map<string, PriceChangeLine>();
              for (const line of changes) unique.set(`${line.source}:${line.sku}`, line);
              const lines = [...unique.values()];
              if (lines.length > 0) {
                try {
                  await savePriceCorrection(lines);
                } catch {
                  // dokument korekty jest dodatkiem do zapisu cen
                }
              }
              if (!alive) return;
              await loadAlerts();
              notifyDataChanged();
            },
          },
        ]);
      } catch {
        // BrickLink / BrickOwl missing or network — keep cached alerts
      } finally {
        if (alive) setPriceRefreshing(false);
      }
    }
    async function fetchLaunchPhotos() {
      await enqueueFetchBatch([
        {
          kind: "photos",
          label: "SKU",
          run: async () => {
            const [stock, wanted] = await Promise.all([
              listInventory({ status: "IN_STOCK" }),
              listWishlist(),
            ]);
            if (!alive) return;
            const skus = [
              ...new Set(
                [
                  ...stock.map((item) => item.productSku),
                  ...wanted.map((row) => row.sku),
                ].filter(Boolean),
              ),
            ];
            if (skus.length === 0) return;
            await fetchCatalogPhotosForSkus(skus);
            if (alive) notifyDataChanged();
          },
        },
      ]);
    }
    async function boot() {
      await loadAlerts();
      try {
        const queued = await getApiQuotaQueue();
        if (queued.ready) {
          await clearApiQuotaQueue();
          if (queued.kinds.includes("prices")) await fetchPrices(true);
          if (queued.kinds.includes("photos")) await fetchLaunchPhotos();
          if (queued.kinds.includes("sku")) {
            await enqueueFetchBatch([
              {
                kind: "sku",
                label: "SKU",
                run: async () => {
                  await fetchImportMinifigSkus(null);
                  if (alive) notifyDataChanged();
                },
              },
            ]);
          }
          return;
        }
      } catch {
        /* queue optional */
      }
      const interval = loadPriceRefreshInterval();
      const wantPrices =
        interval > 0 ? pricesAreStale(interval) : launch.prices;
      if (wantPrices) {
        await fetchPrices(true);
      }
      if (launch.photos) {
        try {
          const quotas = await getApiQuotaStatus();
          const photoBlocked = isQuotaBlocked(quotas, [
            "bricklink",
            "brickowl",
            "rebrickable",
          ]);
          if (!photoBlocked) {
            await fetchLaunchPhotos();
          } else if (alive) {
            setQuotaHint(worstQuota(quotas));
            setQuotaHintHidden(false);
          }
        } catch {
          // catalog photos optional
        }
      }
    }
    void boot();
    const timer =
      priceInterval > 0
        ? window.setInterval(() => {
            void (async () => {
              if (pricesAreStale(loadPriceRefreshInterval())) {
                await fetchPrices(false);
              }
            })();
          }, priceInterval * 60_000)
        : undefined;
    return () => {
      alive = false;
      if (timer) window.clearInterval(timer);
    };
  }, [needsWarehouse, priceInterval]);

  useEffect(() => {
    if (needsWarehouse === null) return;
    hideAppSplash();
  }, [needsWarehouse]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen("app-close-requested", async () => {
          if (quittingRef.current) return;
          const choice = await confirm({
            title: t("app.quitTitle"),
            message: t("app.quitMsg"),
            confirmLabel: t("app.quit"),
            altLabel: t("app.quitNoSave"),
            danger: false,
          });
          if (!choice || cancelled) return;
          quittingRef.current = true;
          if (choice !== "skip") {
            try {
              await createAutoBackup();
            } catch {
              // still quit
            }
          }
          const { getCurrentWindow } = await import("@tauri-apps/api/window");
          await getCurrentWindow().destroy();
        }),
      )
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [confirm, t]);

  if (needsWarehouse === null) {
    return (
      <>
        {dialog}
        <SplashScreen />
      </>
    );
  }

  if (needsWarehouse) {
    return (
      <>
        {dialog}
        <FirstWarehouseGate
          themePref={themePref}
          onThemeChange={setThemePref}
          onCreated={() => void refreshWarehouseGate()}
        />
      </>
    );
  }

  return (
    <div className="app-shell flex text-[var(--text)]">
      <aside className="app-sidebar flex w-60 shrink-0 flex-col">
        <div className="app-brand shrink-0 border-b border-[var(--border)] px-4 py-4">
          <img
            src="/app-icon.png"
            alt=""
            className="app-brand-icon"
            width={56}
            height={56}
            decoding="async"
          />
          <p className="text-xs font-semibold tracking-wide text-[var(--accent)] uppercase">
            {t("app.tag")}
          </p>
          <h1 className="text-lg font-semibold tracking-tight">{t("app.name")}</h1>
        </div>
        <nav className="flex min-h-0 flex-1 flex-col gap-1 overflow-auto p-2">
          {mainNav.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={view === item.id ? "page" : undefined}
              onClick={() => openTab(item.id)}
              className="app-nav-btn"
            >
              {t(item.labelKey)}
            </button>
          ))}

          <NavGroup
            label={t("app.groupWarehouse")}
            open={warehouseOpen}
            onToggle={() => toggleGroup("warehouse")}
          >
            {warehouseNav.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-current={view === item.id ? "page" : undefined}
                onClick={() => openTab(item.id)}
                className="app-nav-btn"
              >
                {t(item.labelKey)}
              </button>
            ))}
          </NavGroup>
          <NavGroup
            label={t("app.groupSales")}
            open={salesOpen}
            onToggle={() => toggleGroup("sales")}
          >
            {salesNav.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-current={view === item.id ? "page" : undefined}
                onClick={() => openTab(item.id)}
                className="app-nav-btn"
              >
                {t(item.labelKey)}
              </button>
            ))}
          </NavGroup>
          <div className="mt-3">
            <button
              type="button"
              aria-current={view === "bricklink" ? "page" : undefined}
              onClick={() => openTab("bricklink")}
              className="app-nav-disclosure app-nav-btn-beta"
            >
              <span className="app-nav-beta-label">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M9 3h6M10 3v5.2L5.6 18.1A2.4 2.4 0 0 0 7.8 21.5h8.4a2.4 2.4 0 0 0 2.2-3.4L14 8.2V3"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path d="M8.2 14h7.6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
                <span>{t("nav.bricklink")}</span>
              </span>
              <span className="app-nav-beta">{t("nav.bricklinkBeta")}</span>
            </button>
          </div>
          {accountingOn ? (
            <NavGroup
              label={t("app.groupFinance")}
              open={financeOpen}
              onToggle={() => toggleGroup("finance")}
            >
              {financeNav.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-current={view === item.id ? "page" : undefined}
                  onClick={() => openTab(item.id)}
                  className="app-nav-btn"
                >
                  {t(item.labelKey)}
                </button>
              ))}
            </NavGroup>
          ) : null}
          <NavGroup
            label={t("app.general")}
            open={adminOpen}
            onToggle={() => toggleGroup("admin")}
          >
            {adminNav.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-current={view === item.id ? "page" : undefined}
                onClick={() => openTab(item.id)}
                className="app-nav-btn"
              >
                {t(item.labelKey)}
              </button>
            ))}
          </NavGroup>
        </nav>
        <SidebarFooter
          themePref={themePref}
          onThemeChange={setThemePref}
          uiScale={uiScale}
          onUiScaleChange={(value) => {
            saveUiScale(value);
            applyUiScale(value);
            setUiScale(value);
          }}
          profileActive={profileHub}
          onProfile={() => setProfileHub(true)}
        />
      </aside>
      <main className="app-main relative flex flex-1 flex-col">
        <header className="app-tabbar">
          <div className="app-tabs" role="tablist">
            {tabs.map((id) => {
              const item = NAV.find((nav) => nav.id === id);
              const label = item ? t(item.labelKey) : id;
              const active = view === id;
              return (
                <Fragment key={id}>
                  <div
                    className={`app-tab${active ? " is-active" : ""}`}
                    role="tab"
                    aria-selected={active}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      setTabMenu({ x: event.clientX, y: event.clientY, id });
                    }}
                  >
                    <button type="button" className="app-tab-label" onClick={() => activateView(id)}>
                      {label}
                    </button>
                    {id !== "dashboard" ? (
                      <button
                        type="button"
                        className="app-tab-close"
                        aria-label={t("tabs.close")}
                        onClick={() => closeTab(id)}
                      >
                        ×
                      </button>
                    ) : null}
                  </div>
                  {id === "dashboard" ? (
                    <button
                      type="button"
                      className="app-tab app-tab-x"
                      aria-label={t("tabs.closeOthers")}
                      title={t("tabs.closeOthers")}
                      disabled={tabs.length <= 1}
                      onClick={() => closeOtherTabs()}
                    >
                      ×
                    </button>
                  ) : null}
                </Fragment>
              );
            })}
          </div>
          <ApiQuotaBar rows={quotaRows} accounts={quotaAccounts} />
          <div className="flex shrink-0 items-center gap-2 px-2 pb-2">
            <ProfileMenu
              profile={profile}
              open={profileHub}
              onOpenChange={setProfileHub}
              onSwitchProfile={onSwitchProfile}
              onOpened={onProfileOpened}
            />
            {apiBusy && view !== "dashboard" ? (
              <GithubUpdateDock
                compact
                downloading
                onOpenSettings={() => {
                  openTab("settings");
                  window.setTimeout(() => window.dispatchEvent(new Event("accounts-focus")), 50);
                }}
              />
            ) : null}
            <button
              type="button"
              className="app-icon-btn"
              aria-label={t("common.refresh")}
              title={t("common.refresh")}
              onClick={() => notifyDataChanged()}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M20 12a8 8 0 1 1-2.2-5.5"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <path
                  d="M20 4v6h-6"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <p className="app-muted text-sm">
              {formatDate(todayIso())} · {formatClock(now)}
            </p>
          </div>
        </header>
        <div className="app-tab-panes">
          {gateError ? (
            <StatusOk
              className="absolute left-6 top-4 z-10"
              tone="error"
              text={gateError}
              onClose={() => setGateError(null)}
            />
          ) : null}
          {tabs.map((id) => (
            <section
              key={id}
              className="app-main-scroll app-tab-pane p-6"
              hidden={id !== view}
            >
              {id === "dashboard" ? (
                <Dashboard
                  stats={stats}
                  statsError={statsError}
                  onClearStatsError={() => setStatsError(null)}
                  priceAlerts={priceAlerts}
                  wishlistCount={wishlistCount}
                  priceRefreshing={priceRefreshing}
                  windowsHidden={dashBare}
                  onOpenWishlist={(dealOnly) => {
                    openWishlistDeals({ dealOnly });
                    openTab("wishlist");
                  }}
                  onOpenStock={() => openTab("stock")}
                />
              ) : id === "receipts" ? (
                <ReceiptPage active={id === view} />
              ) : id === "stock" ? (
                <StockPage />
              ) : id === "stocktake" ? (
                <StocktakePage />
              ) : id === "wishlist" ? (
                <WishlistPage active={id === view} />
              ) : id === "sales" ? (
                <SalesPage active={id === view} />
              ) : id === "valuation" ? (
                <ValuationPage />
              ) : id === "customers" ? (
                <CustomersPage active={id === view} />
              ) : id === "bricklink" ? (
                <BrickLinkPage active={id === view} />
              ) : id === "locations" ? (
                <LocationsPage active={id === view} />
              ) : id === "reports" ? (
                <ReportsPage />
              ) : id === "history" ? (
                <HistoryPage />
              ) : id === "settings" ? (
                <SettingsPage onSwitchProfile={onSwitchProfile} />
              ) : id === "accounting" && accountingOn ? (
                <AccountingPage />
              ) : id === "profile" ? (
                <ProfilePage onOpenSettings={() => openTab("settings")} />
              ) : (
                <Placeholder label={currentLabel} />
              )}
            </section>
          ))}
        </div>
        {view === "dashboard" ? (
          <GithubUpdateDock
            downloading={apiBusy}
            onOpenSettings={() => {
              openTab("settings");
              window.setTimeout(() => window.dispatchEvent(new Event("accounts-focus")), 50);
            }}
          />
        ) : null}
        {tabMenu ? (
          <div
            className="tab-context-menu"
            style={{ left: tabMenu.x, top: tabMenu.y }}
            role="menu"
          >
            <button
              type="button"
              role="menuitem"
              disabled={tabs.indexOf(tabMenu.id) <= 0}
              onClick={() => {
                closeTabsDirection(tabMenu.id, "left");
                setTabMenu(null);
              }}
            >
              {t("tabs.closeLeft")}
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={tabs.indexOf(tabMenu.id) >= tabs.length - 1}
              onClick={() => {
                closeTabsDirection(tabMenu.id, "right");
                setTabMenu(null);
              }}
            >
              {t("tabs.closeRight")}
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={!closedTabsRef.current.some((id) => !tabs.includes(id))}
              onClick={() => {
                restoreClosedTab();
                setTabMenu(null);
              }}
            >
              {t("tabs.restore")}
            </button>
          </div>
        ) : null}
      </main>
      {quotaHint && (quotaHint.warn || quotaHint.blocked) && !quotaHintHidden ? (
        <StatusOk
          className="mx-4 mb-2"
          tone={quotaHint.blocked ? "error" : "ok"}
          text={t(quotaHint.blocked ? "api.quotaBlocked" : "api.quotaWarn", {
            provider: quotaHint.provider,
            count: quotaHint.count,
            limit: quotaHint.limit,
            eta: formatResetsIn(
              quotaHint.resetsInSecs,
              (n) => t("api.quotaEtaMin", { n }),
              (n) => t("api.quotaEtaHr", { n }),
            ),
          })}
          onClose={() => setQuotaHintHidden(true)}
        />
      ) : null}
      {dialog}
      <WarehousePreviewHost />
    </div>
  );
}

function NavGroup({
  label,
  open,
  onToggle,
  children,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className="mt-3">
      <button
        type="button"
        className="app-nav-disclosure"
        onClick={onToggle}
        aria-expanded={open}
      >
        {label}
        <span className={`app-nav-disclosure-chevron${open ? " is-open" : ""}`} aria-hidden>
          ▸
        </span>
      </button>
      {open ? <div className="mt-1 flex flex-col gap-0.5">{children}</div> : null}
    </div>
  );
}

function Dashboard({
  stats,
  statsError,
  onClearStatsError,
  priceAlerts,
  wishlistCount,
  priceRefreshing,
  windowsHidden,
  onOpenWishlist,
  onOpenStock,
}: {
  stats: DashboardStats | null;
  statsError: string | null;
  onClearStatsError: () => void;
  priceAlerts: Product[];
  wishlistCount: number;
  priceRefreshing: boolean;
  windowsHidden: boolean;
  onOpenWishlist: (dealOnly: boolean) => void;
  onOpenStock: () => void;
}) {
  const { t } = useI18n();
  const { format } = useMoney();
  const [displayName, setDisplayName] = useState(() => loadDisplayName());
  const [customers, setCustomers] = useState<CustomerChart[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [profitLocationId, setProfitLocationId] = useState("");
  const [profitSpread, setProfitSpread] = useState<number | null>(null);
  const [profitPick, setProfitPick] = useState(false);
  const [vatSale, setVatSale] = useState<{
    before: number;
    after: number;
    beforeIds: number[];
    afterIds: number[];
  } | null>(null);
  useEffect(() => subscribeDisplayName(() => setDisplayName(loadDisplayName())), []);
  useEffect(() => {
    void fetchCustomerChart()
      .then(setCustomers)
      .catch(() => setCustomers([]));
  }, [stats]);
  useEffect(() => {
    void listLocations()
      .then(setLocations)
      .catch(() => setLocations([]));
  }, [stats]);
  useEffect(() => {
    const locationId = profitLocationId ? Number(profitLocationId) : null;
    void fetchDashboardStats(locationId)
      .then((data) => setProfitSpread(data.unrealizedSpreadGrosze))
      .catch(() => setProfitSpread(null));
  }, [stats, profitLocationId]);
  useEffect(() => {
    void listInventory({ status: "IN_STOCK" })
      .then((rows) => {
        const beforeIds: number[] = [];
        const afterIds: number[] = [];
        for (const row of rows) {
          if (!row.purchaseDate) continue;
          if (halfYearPassed(row.purchaseDate)) afterIds.push(row.id);
          else beforeIds.push(row.id);
        }
        setVatSale({
          before: beforeIds.length,
          after: afterIds.length,
          beforeIds,
          afterIds,
        });
      })
      .catch(() => setVatSale(null));
  }, [stats]);
  const cards: Array<{
    key: string;
    label: string;
    value: string;
    icon: ReactNode;
    info?: string;
  }> = [
    {
      key: "products",
      label: t("dash.products"),
      value: stats ? String(stats.productCount) : "—",
      icon: <IconBox />,
    },
    {
      key: "in_warehouse",
      label: t("dash.inWarehouse"),
      value: stats ? String(stats.inWarehouseCount) : "—",
      icon: <IconWarehouseMini />,
    },
    {
      key: "sold",
      label: t("dash.sold"),
      value: stats ? String(stats.soldCount) : "—",
      icon: <IconTagSold />,
    },
    {
      key: "purchase_value",
      label: t("dash.purchaseValue"),
      value: stats ? format(stats.stockPurchaseValueGrosze) : "—",
      icon: <IconWallet />,
    },
    {
      key: "market_value",
      label: t("dash.marketValue"),
      value: stats ? format(stats.stockMarketValueGrosze) : "—",
      icon: <IconSpark />,
    },
    {
      key: "unrealized",
      label: t("dash.unrealized"),
      value:
        profitLocationId && profitSpread != null
          ? format(profitSpread)
          : stats
            ? format(stats.unrealizedSpreadGrosze)
            : "—",
      icon: <IconArrowUpRight />,
      info: t("dash.unrealizedInfo"),
    },
    {
      key: "realized",
      label: t("dash.realized"),
      value: stats ? format(stats.realizedProfitGrosze) : "—",
      icon: <IconCheckCircle />,
      info: t("dash.realizedInfo"),
    },
    {
      key: "vat_free",
      label: t("dash.vatFreeSale"),
      value: "",
      icon: <IconCheckCircle />,
      info: t("dash.vatFreeInfo"),
    },
  ];

  return (
    <div className={windowsHidden ? "dash-plain flex min-h-full flex-col pb-8" : "flex min-h-full flex-col pb-8"}>
      <div className="dash-windows flex min-h-0 flex-1 flex-col">
      <section className="dash-hero app-card">
        <div className="dash-hero-copy">
          <p className="dash-hero-kicker">{t("app.name")}</p>
          <h2 className="dash-hero-title">{t(greetingKey(), { name: displayName })}</h2>
          <p className="app-muted text-sm">
            {formatDate(todayIso())} · {t("dash.heroSub")}
          </p>
        </div>
        <div className="dash-hero-art" aria-hidden>
          <LegoBrick />
        </div>
      </section>
      {statsError ? (
        <StatusOk
          className="mt-3"
          tone="error"
          text={t("dash.statsError", { error: statsError })}
          onClose={onClearStatsError}
        />
      ) : null}
      <div className="mt-6 flex flex-1 flex-col justify-center gap-6">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {cards.map((card) => (
          <article key={card.key} className="app-card p-4">
            <div className="flex items-center gap-2">
              <span className="text-[var(--accent)]">{card.icon}</span>
              <p className="app-muted text-sm">{card.label}</p>
              {card.info ? <InfoHover text={card.info} /> : null}
              {card.key === "unrealized" ? (
                <button
                  type="button"
                  className="app-icon-btn ml-auto"
                  aria-label={t("dash.profitWarehouse")}
                  title={t("dash.profitWarehouse")}
                  onClick={() => setProfitPick((open) => !open)}
                >
                  <IconWarehouseMini />
                </button>
              ) : null}
            </div>
            {card.key === "unrealized" && profitPick ? (
              <div className="mt-2">
                <PinnedSelect
                  label={t("dash.profitWarehouse")}
                  value={profitLocationId}
                  onChange={setProfitLocationId}
                  options={[
                    { value: "", label: t("locations.allWarehouses") },
                    ...locations.map((location) => ({
                      value: String(location.id),
                      label: locationLabel(location),
                    })),
                  ]}
                />
              </div>
            ) : null}
            {card.key === "vat_free" ? (
              <div className="mt-2 flex gap-4">
                {(["before", "after"] as VatSaleBucket[]).map((bucket) => {
                  const count = vatSale ? vatSale[bucket] : null;
                  const ids = vatSale ? (bucket === "before" ? vatSale.beforeIds : vatSale.afterIds) : [];
                  return (
                    <button
                      key={bucket}
                      type="button"
                      className="text-left"
                      disabled={!vatSale}
                      onClick={() => {
                        openVatSaleInstances({ bucket, ids });
                        onOpenStock();
                      }}
                    >
                      <span className="app-muted block text-xs">
                        {bucket === "before" ? t("dash.vatFreeBefore") : t("dash.vatFreeAfter")}
                      </span>
                      <span
                        className="text-2xl font-semibold tracking-tight"
                        style={{ color: bucket === "before" ? "var(--danger)" : "var(--ok)" }}
                      >
                        {count == null ? "—" : String(count)}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="mt-2 text-2xl font-semibold tracking-tight">{card.value}</p>
            )}
          </article>
        ))}
      </div>
      <div className="mt-3 grid gap-3 xl:grid-cols-4">
        <FinanceStats metrics={["revenue", "orders", "customers"]} />
        <section className="app-card p-4">
          <h3 className="mb-2 font-semibold tracking-tight">{t("charts.byCustomer")}</h3>
          <CustomerChartList rows={customers} />
        </section>
        <section className="app-card p-4">
          <h3 className="font-semibold tracking-tight">{t("dash.recentPurchases")}</h3>
          {!stats || stats.recentPurchases.length === 0 ? (
            <p className="app-muted mt-3 text-sm">{t("common.empty")}</p>
          ) : (
            <ul className="mt-3 space-y-2 text-sm">
              {stats.recentPurchases.map((item) => (
                <li key={item.id} className="flex justify-between gap-3">
                  <span>
                    {formatDate(item.purchaseDate)} · {item.vendor ?? t("dash.noSource")} ·{" "}
                    {item.itemCount} {t("dash.pcs")}
                  </span>
                  <span>{format(item.itemsTotalGrosze)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="app-card p-4">
          <h3 className="font-semibold tracking-tight">{t("dash.recentSales")}</h3>
          {!stats || stats.recentSales.length === 0 ? (
            <p className="app-muted mt-3 text-sm">{t("common.empty")}</p>
          ) : (
            <ul className="mt-3 space-y-2 text-sm">
              {stats.recentSales.map((item) => (
                <li key={item.id} className="flex justify-between gap-3">
                  <span>
                    {formatDate(item.saleDate)} · {item.instanceNumber}
                  </span>
                  <span style={{ color: item.resultGrosze >= 0 ? "#30d158" : "var(--danger)" }}>
                    {format(item.resultGrosze)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <section className="deal-group">
        <div className="deal-group-head">
          <h3>{t("dash.priceAlerts")}</h3>
          <div className="mt-2 flex gap-4">
            <button type="button" className="text-left" onClick={() => onOpenWishlist(false)}>
              <span className="app-muted block text-xs">{t("dash.wishlistCount")}</span>
              <span className="text-2xl font-semibold tracking-tight">{wishlistCount}</span>
            </button>
            <button type="button" className="text-left" onClick={() => onOpenWishlist(true)}>
              <span className="app-muted block text-xs">{t("dash.wishlistDeals")}</span>
              <span
                className="text-2xl font-semibold tracking-tight"
                style={{ color: "var(--ok)" }}
              >
                {priceAlerts.length}
              </span>
            </button>
          </div>
          {priceRefreshing ? (
            <p className="app-muted mt-2 text-sm">{t("dash.priceRefresh")}</p>
          ) : null}
        </div>
        {priceAlerts.length > 0 ? (
          <ul className="deal-list">
            {priceAlerts.map((row) => {
              return (
                <li key={row.id}>
                  <button type="button" className="deal-row" onClick={() => onOpenWishlist(true)}>
                    <span className="deal-row-icon" aria-hidden>
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2">
                        <path d="M12 5v10" />
                        <path d="m8 11 4 4 4-4" />
                      </svg>
                    </span>
                    <span className="deal-row-body">
                      <span className="deal-row-title">
                        {t("dash.priceAlertItem", { name: row.name, sku: row.sku })}
                      </span>
                      <span className="deal-row-sub">
                        {t("dash.priceAlertWhy", {
                          target: format(row.wantedPriceGrosze ?? 0),
                          bl: quotedMarketGrosze(row.blPriceGrosze) != null
                            ? format(quotedMarketGrosze(row.blPriceGrosze) ?? 0)
                            : "—",
                          bo: quotedMarketGrosze(row.boPriceGrosze) != null
                            ? format(quotedMarketGrosze(row.boPriceGrosze) ?? 0)
                            : "—",
                        })}
                      </span>
                    </span>
                    <DealPriceBars
                      target={row.wantedPriceGrosze}
                      bl={quotedMarketGrosze(row.blPriceGrosze)}
                      bo={quotedMarketGrosze(row.boPriceGrosze)}
                      blLabel="BL"
                      boLabel="BO"
                    />
                    <span className="deal-row-chevron" aria-hidden>
                      ›
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </section>
      </div>
      </div>
      <p className="app-legal">{t("app.legal")}</p>
    </div>
  );
}

function Placeholder({ label }: { label: string }) {
  const { t } = useI18n();
  return <p className="app-muted text-sm">{t("app.module", { name: label })}</p>;
}

function IconBox() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
      <path d="M3.3 7.4 12 12l8.7-4.6" />
    </svg>
  );
}

function IconWarehouseMini() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M3 10.5 12 4l9 6.5V20a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-9.5Z" />
      <path d="M9 21v-7h6v7" />
    </svg>
  );
}

function IconTagSold() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M20.59 13.41 11 3.82V1H8v2.82l-7 7L9.59 20.41a2 2 0 0 0 2.82 0l8.18-8.18a2 2 0 0 0 0-2.82Z" />
      <path d="M6.5 6.5h.01" />
    </svg>
  );
}

function IconWallet() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M17 9V4H3v16h18V9H17Z" />
      <path d="M20 9H17a2 2 0 0 0 0 4h3V9Z" />
      <path d="M7 16h6" />
    </svg>
  );
}

function IconSpark() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M12 2l1.5 7L21 12l-7.5 3L12 22l-1.5-7L3 12l7.5-3L12 2Z" />
      <path d="M4 20l2-2" />
    </svg>
  );
}

function IconArrowUpRight() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M7 17L17 7" />
      <path d="M7 7h10v10" />
    </svg>
  );
}

function IconCheckCircle() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7">
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 12.5 10.7 14.7 15.5 9.9" />
    </svg>
  );
}
