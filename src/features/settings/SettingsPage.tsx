import { open, save } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AddressFields } from "../../components/AddressFields";
import { InfoHover } from "../../components/InfoHover";
import { BusyOverlay } from "../../components/BusyOverlay";
import { StatusOk } from "../../components/StatusOk";
import { useConfirm } from "../../components/ConfirmDialog";
import { LOCALES, localeLabel, useI18n } from "../../i18n";
import { errorMessage } from "../../lib/api";
import {
  activeProfile,
  clearProfilePassword,
  notifyProfileChanged,
  recoverProfilePassword,
  renameProfile,
  replaceResetHint,
  setProfilePassword,
  checkHintAnswer,
} from "../../lib/profilesApi";
import {
  getAccountingConfig,
  setAccountingConfig,
  type AccountingConfig,
} from "../../lib/accountingApi";
import { loadNavAutoClose, saveNavAutoClose } from "../../lib/navPrefs";
import { loadAutoDashboard, saveAutoDashboard } from "../../lib/autoDashboardPrefs";
import {
  loadSkuLinkTarget,
  saveSkuLinkTarget,
  type SkuLinkTarget,
} from "../../lib/skuLinks";
import { listModeKey, needsWarehouse, type ListMode } from "../../lib/listMode";
import { clearApiCancel, requestApiCancel } from "../../lib/fetchQueue";
import { getApiQuotaCap, setApiQuotaCap } from "../../lib/apiQuota";
import { guardBulkFetch } from "../../lib/apiQuotaGuard";
import { formatBusyEta } from "../../lib/apiProgress";
import {
  applyDataPaths,
  applyDataRoot,
  BACKUP_KEEP_OPTIONS,
  createLocalBackup,
  deleteLocalBackup,
  exportDatabase,
  fetchDataPaths,
  openDataLocation,
  getBackupKeep,
  listAppFiles,
  listLocalBackups,
  restoreDatabase,
  deleteAppFile,
  deleteAllAppFiles,
  type AppFile,
  setBackupKeep,
  setCatalogImagesDir,
  setAccountingDocsDir,
  type BackupKeep,
} from "../../lib/backupApi";
import { formatDate } from "../../lib/date";
import { applyUiSettings, collectUiSettings } from "../../lib/uiBackup";
import { detectDataRoot } from "../../lib/dataRoot";
import { DataPathsMode, type PathsMode } from "./DataPathsMode";
import {
  exportBricklinkXml,
  exportKlockoradarCsv,
  exportRebrickableCsv,
  importBricklinkXml,
  importKlockoradarCsv,
  importRebrickableCsv,
  previewBricklinkXml,
  previewKlockoradarCsv,
  previewRebrickableCsv,
  undoCsvImport,
} from "../../lib/importApi";
import { markPurchaseReceivedFree } from "../../lib/inventoryApi";
import { locationLabel } from "../../lib/locationLabel";
import { listLocations } from "../../lib/locationsApi";
import { useMoney } from "../../lib/CurrencyProvider";
import { CURRENCIES, currencySuffix, type Currency } from "../../lib/money";
import { notifyDataChanged, useDataReload } from "../../lib/dataEvents";
import {
  addMinifigsFromSets,
  fetchCatalogPhotosForSkus,
  fetchImportMinifigSkus,
  FX_INTERVALS,
  EMPTY_SELLER,
  getSellerProfile,
  getSalesChannels,
  setSalesChannels,
  setSellerProfile,
  SALES_CHANNEL_PROPOSALS,
  type SalesChannels,
  type SellerProfile,
} from "../../lib/settingsApi";
import {
  applyUiScale,
  loadUiScale,
  saveUiScale,
  subscribeUiScale,
  UI_SCALES,
  type UiScale,
} from "../../lib/uiScale";
import { loadDisplayName, saveDisplayName } from "../../lib/displayName";
import { resetThemeAfterWipe } from "../../lib/theme";
import {
  isPriceRefreshInterval,
  loadPriceRefreshInterval,
  PRICE_REFRESH_INTERVALS,
  savePriceRefreshInterval,
  type PriceRefreshInterval,
} from "../../lib/priceRefreshPrefs";
import {
  ACCOUNT_PROBE_INTERVALS,
  isAccountProbeInterval,
  loadAccountProbeInterval,
  saveAccountProbeInterval,
  type AccountProbeInterval,
} from "../../lib/accountProbePrefs";
import { loadLaunchFetch, saveLaunchFetch } from "../../lib/launchFetchPrefs";
import {
  connectedAccountsStatus,
  getResetHintQuestion,
  hasResetPassword,
  recoverResetPassword,
  resetApplication,
  saveResetHint,
  setResetPassword,
  type ConnectedAccountsStatus,
} from "../../lib/settingsApi";
import { AccountsConnectSection } from "./AccountsConnectSection";
import {
  formatBackupSize,
  formatBackupTime,
  type BackupInfo,
  type DataPaths,
} from "../../types/backup";
import {
  actionLabelKey,
  formatImportResult,
  type ImportPreview,
  type ImportResult,
} from "../../types/import";
import type { Location } from "../../types/location";

export function SettingsPage({ onSwitchProfile }: { onSwitchProfile?: () => void }) {
  const { t, locale, setLocale } = useI18n();
  const {
    bookCurrency,
    displayCurrency,
    setBookCurrency,
    setDisplayCurrency,
    setFxEnabled,
    fxEnabled,
    fxIntervalMin,
    setFxIntervalMin,
    fxRate,
    fxDate,
    fxError,
    setFxError,
    format,
  } = useMoney();
  const { confirm, dialog } = useConfirm();
  const [settingsTab, setSettingsTab] = useState<
    "general" | "sales" | "catalog" | "security" | "data"
  >("general");
  const [paths, setPaths] = useState<DataPaths | null>(null);
  const [pathsMode, setPathsMode] = useState<PathsMode>("manual");
  const [dataRoot, setDataRoot] = useState("");
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [appFiles, setAppFiles] = useState<AppFile[]>([]);
  const [selectedAppFiles, setSelectedAppFiles] = useState<string[]>([]);
  const [selectedBackups, setSelectedBackups] = useState<string[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [importWarehouse, setImportWarehouse] = useState<{ id: number; name: string } | null>(
    null,
  );
  const [warehouseAskOpen, setWarehouseAskOpen] = useState(false);
  const [warehouseAskChoice, setWarehouseAskChoice] = useState("");
  const warehouseAsk = useRef<((id: number | null) => void) | null>(null);
  const previewSectionRef = useRef<HTMLElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [hideImportAgain, setHideImportAgain] = useState(false);
  const [hideAppFilesHint, setHideAppFilesHint] = useState(false);
  const [previewSource, setPreviewSource] = useState<"kr" | "bl" | "rb">("kr");
  const [lastImport, setLastImport] = useState<ImportResult | null>(null);
  const [passwordConfigured, setPasswordConfigured] = useState(false);
  const [backupKeep, setBackupKeepState] = useState<BackupKeep>(5);
  const [newPassword, setNewPassword] = useState("");
  const [oldPassword, setOldPassword] = useState("");
  const [hintQuestion, setHintQuestion] = useState("");
  const [hintAnswer, setHintAnswer] = useState("");
  const [hintOk, setHintOk] = useState<boolean | null>(null);
  const [savedHint, setSavedHint] = useState<string | null>(null);
  const [remindAnswer, setRemindAnswer] = useState("");
  const [remindPassword, setRemindPassword] = useState("");
  const [resetPassword, setResetPasswordInput] = useState("");
  const [appFilesPassword, setAppFilesPassword] = useState("");
  const [backupPassword, setBackupPassword] = useState("");
  const [profileRemindPassword, setProfileRemindPassword] = useState("");
  const [krMode, setKrMode] = useState<ListMode>("stock");
  const [krAddMinifigs, setKrAddMinifigs] = useState(false);
  const [blAddMinifigs, setBlAddMinifigs] = useState(false);
  const [rbAddMinifigs, setRbAddMinifigs] = useState(false);
  const [blMode, setBlMode] = useState<ListMode>("stock");
  const [rbMode, setRbMode] = useState<ListMode>("stock");
  const [importFree, setImportFree] = useState(false);
  const [skuLink, setSkuLink] = useState<SkuLinkTarget>(() => loadSkuLinkTarget());
  const [navAutoClose, setNavAutoClose] = useState(() => loadNavAutoClose());
  const [autoDashboard, setAutoDashboard] = useState(() => loadAutoDashboard());
  const [priceRefresh, setPriceRefresh] = useState<PriceRefreshInterval>(
    () => loadPriceRefreshInterval(),
  );
  const [accountProbe, setAccountProbe] = useState<AccountProbeInterval>(
    () => loadAccountProbeInterval(),
  );
  const [launchFetch, setLaunchFetch] = useState(() => loadLaunchFetch());
  const [apiCap, setApiCap] = useState(100);
  const [accCfg, setAccCfg] = useState<AccountingConfig | null>(null);
  const [salesChannels, setSalesChannelsState] = useState<SalesChannels>({
    decided: false,
    channels: [],
    rejected: [],
  });
  const [channelDraft, setChannelDraft] = useState("");
  const [accounts, setAccounts] = useState<ConnectedAccountsStatus | null>(null);
  const [backupPage, setBackupPage] = useState(0);
  const [backupPageSize, setBackupPageSize] = useState(() => {
    const raw = Number(localStorage.getItem("lego-warehouse-backups-page-size"));
    return raw === 5 || raw === 10 || raw === 25 || raw === 50 ? raw : 10;
  });
  const [uiScale, setUiScale] = useState<UiScale>(() => loadUiScale());
  const [displayName, setDisplayName] = useState(() => loadDisplayName());
  const [seller, setSeller] = useState<SellerProfile>(EMPTY_SELLER);
  const stopMinifigs = useRef(false);
  const [minifigsJob, setMinifigsJob] = useState<{
    current: number;
    total: number;
    sku: string;
  } | null>(null);
  const minifigsStarted = useRef<number | null>(null);
  const [minifigsNow, setMinifigsNow] = useState(() => Date.now());
  const busyStarted = useRef<number | null>(null);
  const [busyNow, setBusyNow] = useState(() => Date.now());
  const [busyDock, setBusyDock] = useState(false);

  const load = useCallback(async () => {
    try {
      const [dataPaths, localBackups, appFileRows, locationRows, hasPassword, accountStatus, accounting, sellerRow, keep, hint, channelRow] =
        await Promise.all([
          fetchDataPaths(),
          listLocalBackups(),
          listAppFiles(),
          listLocations(),
          hasResetPassword(),
          connectedAccountsStatus(),
          getAccountingConfig(),
          getSellerProfile(),
          getBackupKeep(),
          getResetHintQuestion(),
          getSalesChannels(),
        ]);
      setPaths(dataPaths);
      const detectedRoot = detectDataRoot(dataPaths);
      if (detectedRoot) {
        setDataRoot(detectedRoot);
        setPathsMode("auto");
      }
      setBackups(localBackups);
      setAppFiles(appFileRows);
      setSelectedBackups((current) =>
        current.filter((path) => localBackups.some((backup) => backup.path === path)),
      );
      setLocations(locationRows);
      setPasswordConfigured(hasPassword);
      setAccounts(accountStatus);
      setAccCfg(accounting);
      setSeller({ ...EMPTY_SELLER, ...sellerRow });
      setBackupKeepState(keep);
      setSavedHint(hint);
      setSalesChannelsState(channelRow);
      setApiCap(await getApiQuotaCap());
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useDataReload(load);

  useEffect(() => {
    if (!preview) return;
    previewSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [preview]);

  useEffect(() => {
    const pages = Math.max(1, Math.ceil(backups.length / backupPageSize));
    setBackupPage((current) => Math.min(current, pages - 1));
  }, [backups.length, backupPageSize]);

  useEffect(() => subscribeUiScale(setUiScale), []);

  useEffect(() => {
    if (!minifigsJob) {
      minifigsStarted.current = null;
      return;
    }
    if (minifigsStarted.current == null) minifigsStarted.current = Date.now();
    const tick = window.setInterval(() => setMinifigsNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [minifigsJob]);

  useEffect(() => {
    if (!busy || minifigsJob) {
      busyStarted.current = null;
      setBusyDock(false);
      return;
    }
    if (busyStarted.current == null) busyStarted.current = Date.now();
    const show = window.setTimeout(() => setBusyDock(true), 400);
    const tick = window.setInterval(() => setBusyNow(Date.now()), 1000);
    return () => {
      window.clearTimeout(show);
      window.clearInterval(tick);
    };
  }, [busy, minifigsJob]);

  useEffect(() => {
    const value = remindAnswer;
    setHintOk(null);
    if (!savedHint || value.trim().length < 3) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void checkHintAnswer(value)
        .then((ok) => {
          if (!cancelled) setHintOk(ok);
        })
        .catch(() => {
          if (!cancelled) setHintOk(false);
        });
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [remindAnswer, savedHint]);

  const refreshAccounts = useCallback(() => {
    void connectedAccountsStatus()
      .then(setAccounts)
      .catch(() => undefined);
  }, []);

  async function onPickCatalogImagesDir() {
    const dir = await open({
      directory: true,
      multiple: false,
      defaultPath: paths?.catalogImagesDir || undefined,
    });
    if (!dir || Array.isArray(dir)) return;
    setBusy(true);
    try {
      await setCatalogImagesDir(dir);
      setMessage(t("settings.pathsSaved"));
      setError(null);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onPickAccountingDocsDir() {
    const dir = await open({
      directory: true,
      multiple: false,
      defaultPath: paths?.accountingDocsDir || undefined,
    });
    if (!dir || Array.isArray(dir)) return;
    setBusy(true);
    try {
      await setAccountingDocsDir(dir);
      setMessage(t("settings.pathsSaved"));
      setError(null);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onPickDataRoot() {
    const dir = await open({
      directory: true,
      multiple: false,
      defaultPath: dataRoot || undefined,
    });
    if (!dir || Array.isArray(dir)) return;
    setBusy(true);
    try {
      const result = await applyDataRoot(dir);
      setDataRoot(dir);
      setPathsMode("auto");
      setMessage(t("settings.pathsSaved"));
      setError(null);
      await load();
      if (result.needsRelaunch) {
        window.location.reload();
        return;
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onPickDataPath(which: "db" | "secrets" | "backups") {
    if (!paths) return;
    const current =
      which === "secrets"
        ? paths.secretsDir
        : which === "backups"
          ? paths.backupsDir
          : paths.dbPath.replace(/[/\\][^/\\]*$/, "");
    const dir = await open({
      directory: true,
      multiple: false,
      defaultPath: current || undefined,
    });
    if (!dir || Array.isArray(dir)) return;
    const sep = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
    const joined = `${dir.replace(/[\\/]$/, "")}${sep}warehouse.sqlite`;
    setBusy(true);
    try {
      const result = await applyDataPaths({
        dbPath: which === "db" ? joined : paths.dbPath,
        secretsDir: which === "secrets" ? dir : paths.secretsDir,
        backupsDir: which === "backups" ? dir : paths.backupsDir,
      });
      setMessage(t("settings.pathsSaved"));
      setError(null);
      await load();
      if (result.needsRelaunch) {
        window.location.reload();
        return;
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onLocalBackup() {
    setBusy(true);
    try {
      const info = await createLocalBackup();
      setMessage(t("msg.backupCreated", { name: info.fileName }));
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onExport() {
    setBusy(true);
    try {
      const today = new Date().toISOString().slice(0, 10);
      if (backupPassword.trim().length < 8) {
        setError(t("settings.profilePasswordNeeded"));
        setBusy(false);
        return;
      }
      const path = await save({
        title: t("dialog.exportDb"),
        defaultPath: `warehouse-${today}.zip`,
        filters: [{ name: "ZIP", extensions: ["zip"] }],
      });
      if (!path) {
        setBusy(false);
        return;
      }
      const info = await exportDatabase(path, backupPassword, collectUiSettings());
      setMessage(t("msg.backupExported", { path: info.path }));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onRestoreFromFile() {
    const path = await open({
      title: t("settings.restoreTitle"),
      multiple: false,
      filters: [{ name: "ZIP", extensions: ["zip"] }],
    });
    if (!path || Array.isArray(path)) return;
    await restoreFromPath(path);
  }

  async function restoreFromPath(path: string) {
    const ok = await confirm({
      title: t("settings.restore"),
      message: t("confirm.restoreDbMsg", { path }),
      confirmLabel: t("settings.restore"),
      danger: true,
    });
    if (!ok) return;
    const zip = path.toLowerCase().endsWith(".zip");
    if (zip && backupPassword.trim().length < 8) {
      setError(t("settings.profilePasswordNeeded"));
      return;
    }
    setBusy(true);
    try {
      const ui = await restoreDatabase(path, zip ? backupPassword : "");
      applyUiSettings(ui);
      setMessage(t("msg.backupRestored", { path }));
      setError(null);
      await load();
      if (ui) window.location.reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onDeleteBackup(path: string, fileName: string) {
    const ok = await confirm({
      title: t("settings.deleteBackup"),
      message: t("confirm.deleteBackupMsg", { name: fileName }),
      confirmLabel: t("common.delete"),
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await deleteLocalBackup(path);
      setMessage(t("msg.backupDeleted", { name: fileName }));
      setError(null);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function toggleBackup(path: string) {
    setSelectedBackups((current) =>
      current.includes(path) ? current.filter((item) => item !== path) : [...current, path],
    );
  }

  const backupPageCount = Math.max(1, Math.ceil(backups.length / backupPageSize));
  const backupPageSafe = Math.min(backupPage, backupPageCount - 1);
  const pagedBackups = backups.slice(
    backupPageSafe * backupPageSize,
    backupPageSafe * backupPageSize + backupPageSize,
  );
  const pagedSelected = pagedBackups.filter((backup) => selectedBackups.includes(backup.path));

  function toggleAllBackups() {
    const pagePaths = pagedBackups.map((backup) => backup.path);
    const allOnPage = pagePaths.length > 0 && pagePaths.every((path) => selectedBackups.includes(path));
    if (allOnPage) {
      setSelectedBackups((current) => current.filter((path) => !pagePaths.includes(path)));
    } else {
      setSelectedBackups((current) => [...new Set([...current, ...pagePaths])]);
    }
  }

  async function onDeleteSelectedBackups() {
    if (selectedBackups.length === 0) return;
    const ok = await confirm({
      title: t("settings.deleteSelected"),
      message: t("confirm.deleteBackupsMsg", { count: selectedBackups.length }),
      confirmLabel: t("common.delete"),
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const count = selectedBackups.length;
      for (const path of selectedBackups) {
        await deleteLocalBackup(path);
      }
      setSelectedBackups([]);
      setMessage(t("msg.backupsDeleted", { count }));
      setError(null);
      await load();
    } catch (err) {
      setError(errorMessage(err));
      await load();
    } finally {
      setBusy(false);
    }
  }

  function askWarehouse(): Promise<{ id: number; name: string } | null> {
    setWarehouseAskChoice("");
    setWarehouseAskOpen(true);
    return new Promise((resolve) => {
      warehouseAsk.current = (id) => {
        warehouseAsk.current = null;
        setWarehouseAskOpen(false);
        if (id == null) {
          resolve(null);
          return;
        }
        const name = locations.find((location) => location.id === id)?.name ?? "";
        resolve({ id, name });
      };
    });
  }

  function modeSuffix(mode: ListMode): string {
    if (mode === "wanted") return "wanted";
    if (mode === "both") return "both";
    return "stock";
  }

  async function onPickCsvPreview() {
    if (needsWarehouse(krMode)) {
      const picked = await askWarehouse();
      if (!picked) return;
      setImportWarehouse(picked);
    }
    const path = await open({
      title: t("settings.previewTitle", {
        source: "KlockoRadar",
        mode: t(listModeKey(krMode)),
      }),
      multiple: false,
      filters: [{ name: "CSV", extensions: ["csv"] }],
    });
    if (!path || Array.isArray(path)) return;
    setBusy(true);
    try {
      const next = await previewKlockoradarCsv(path, krMode);
      setPreviewSource("kr");
      setPreview(next);
      setHideImportAgain(false);
      setMessage(
        t("settings.previewSummary", {
          mode: t(listModeKey(krMode)),
          owned: next.ownedRows,
          items: next.itemsToCreate,
          wanted: next.wishlistRows,
          skipped: next.skippedRows,
        }),
      );
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
      setPreview(null);
    } finally {
      setBusy(false);
    }
  }

  function onCancelPreview() {
    setPreview(null);
    setMessage(t("msg.previewCancelled"));
  }

  async function afterMinifigs(
    enabled: boolean,
    jobs: { sku: string; quantity: number; wanted: boolean }[],
    locationId: number | null,
    purchaseId: number | null,
  ): Promise<{ extra: string; error: string | null; stopped: boolean }> {
    if (!enabled || jobs.length === 0) return { extra: "", error: null, stopped: false };
    if (
      accounts &&
      !accounts.bricklink.connected &&
      !accounts.brickowl.connected &&
      !accounts.rebrickable.connected
    ) {
      return { extra: "", error: t("settings.krMinifigsNeedRb"), stopped: false };
    }
    try {
      let setsOk = 0;
      let setsFailed = 0;
      let minifigsAdded = 0;
      let itemsCreated = 0;
      let wishlistRows = 0;
      const setJobs = jobs
        .filter((job) => {
          const sku = job.sku.trim().toLowerCase();
          return Boolean(sku) && !sku.startsWith("fig-") && !sku.startsWith("part-");
        })
        .map((job) => ({
          sku: job.sku.trim(),
          quantity: Math.min(999, Math.max(1, Math.floor(Number(job.quantity) || 1))),
          wanted: Boolean(job.wanted),
        }));
      if (setJobs.length === 0) return { extra: "", error: null, stopped: false };
      const uniqueJobs: typeof setJobs = [];
      const seenJobs = new Map<string, number>();
      for (const job of setJobs) {
        const key = job.sku.toLowerCase();
        const slot = seenJobs.get(key);
        if (slot != null) {
          uniqueJobs[slot]!.quantity = Math.min(999, uniqueJobs[slot]!.quantity + job.quantity);
          uniqueJobs[slot]!.wanted = uniqueJobs[slot]!.wanted || job.wanted;
          continue;
        }
        seenJobs.set(key, uniqueJobs.length);
        uniqueJobs.push({ ...job });
      }
      stopMinifigs.current = false;
      await clearApiCancel();
      let stopped = false;
      for (let index = 0; index < uniqueJobs.length; index += 1) {
        if (stopMinifigs.current) {
          stopped = true;
          break;
        }
        const job = uniqueJobs[index]!;
        setMinifigsJob({
          current: index + 1,
          total: uniqueJobs.length,
          sku: job.sku,
        });
        const figs = await addMinifigsFromSets([job], locationId, purchaseId);
        setsOk += figs.setsOk;
        setsFailed += figs.setsFailed;
        minifigsAdded += figs.minifigsAdded;
        itemsCreated += figs.itemsCreated;
        wishlistRows += figs.wishlistRows;
      }
      return {
        extra: ` ${t("settings.krMinifigsResult", {
          ok: setsOk,
          sets: uniqueJobs.length,
          figs: minifigsAdded,
          items: itemsCreated,
          wanted: wishlistRows,
          failed: setsFailed,
        })}`,
        error: null,
        stopped,
      };
    } catch (err) {
      return { extra: "", error: errorMessage(err), stopped: stopMinifigs.current };
    } finally {
      setMinifigsJob(null);
    }
  }

  function previewMode(): ListMode {
    if (previewSource === "bl") return blMode;
    if (previewSource === "rb") return rbMode;
    return krMode;
  }

  function previewSourceLabel(): string {
    if (previewSource === "bl") return "BrickLink";
    if (previewSource === "rb") return "Rebrickable";
    return "KlockoRadar";
  }

  async function onConfirmImport() {
    if (!preview) return;
    if (preview.alreadyImported) {
      const again = await confirm({
        title: t("settings.importAgainTitle"),
        message: t("settings.importAgainMessage"),
        confirmLabel: t("settings.importAgainYes"),
      });
      if (!again) return;
    }
    const mode = previewMode();
    const source = previewSourceLabel();
    let location = needsWarehouse(mode) ? importWarehouse : null;
    if (needsWarehouse(mode) && !location) {
      location = await askWarehouse();
      if (!location) return;
      setImportWarehouse(location);
    }
    setBusy(true);
    try {
      const photoSkus = [
        ...new Set(
          preview.rows
            .filter((row) => row.rowType === "owned" || row.rowType === "wishlist")
            .map((row) => row.sku)
            .filter(Boolean),
        ),
      ];
      const result =
        previewSource === "bl"
          ? await importBricklinkXml(preview.path, location?.id ?? null, mode, importFree)
          : previewSource === "rb"
            ? await importRebrickableCsv(preview.path, location?.id ?? null, mode, importFree)
            : await importKlockoradarCsv(preview.path, location?.id ?? null, mode, importFree);
      setLastImport(result);
      setPreview(null);
      const addMinifigs =
        previewSource === "bl"
          ? blAddMinifigs
          : previewSource === "rb"
            ? rbAddMinifigs
            : krAddMinifigs;
      const jobs =
        result.importedSets && result.importedSets.length > 0
          ? result.importedSets
          : photoSkus.map((sku) => ({ sku, quantity: 1, wanted: mode === "wanted" }));
      const { extra, error: minifigsError, stopped } = await afterMinifigs(
        addMinifigs,
        jobs,
        location?.id ?? null,
        result.purchaseId,
      );
      let skuExtra = "";
      let skuError: string | null = null;
      if (!stopped && result.purchaseId != null) {
        try {
          const cap = await guardBulkFetch(["sku"]);
          if (cap === "continue") {
            const n = await fetchImportMinifigSkus(result.purchaseId);
            if (n > 0) skuExtra = ` ${t("stock.fetchMinifigSkuOk", { count: n })}`;
          } else if (cap === "queue") {
            skuExtra = ` ${t("api.capQueued")}`;
          }
        } catch (err) {
          skuError = errorMessage(err);
        }
      }
      setMessage(
        t("settings.importOk", {
          source,
          mode: t(listModeKey(mode)),
          location: location ? ` → ${locationLabel(location)}` : "",
          result: formatImportResult(result, t),
        }) + extra + skuExtra,
      );
      setError([minifigsError, skuError].filter(Boolean).join(" ") || null);
      if (photoSkus.length > 0) {
        try {
          const cap = await guardBulkFetch(["photos"]);
          if (cap === "continue") {
            await fetchCatalogPhotosForSkus(photoSkus);
          }
        } catch {
          /* brak konta API / sieć — import i tak zostaje */
        }
      }
      if (importFree && result.purchaseId != null) {
        await markPurchaseReceivedFree(result.purchaseId);
      }
      await load();
      notifyDataChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onExportCsv() {
    const today = new Date().toISOString().slice(0, 10);
    const path = await save({
      title: t("settings.exportDialogTitle", {
        source: "KlockoRadar",
        mode: t(listModeKey(krMode)),
      }),
      defaultPath: `klockoradar-${modeSuffix(krMode)}-${today}.csv`,
      filters: [{ name: "CSV", extensions: ["csv"] }],
    });
    if (!path) return;
    setBusy(true);
    try {
      const result = await exportKlockoradarCsv(path, krMode);
      setMessage(
        t("settings.exportOk", {
          source: "KlockoRadar",
          mode: t(listModeKey(krMode)),
          owned: result.ownedRows,
          wanted: result.wishlistRows,
          path: result.path,
        }),
      );
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onPreviewRebrickable() {
    if (needsWarehouse(rbMode)) {
      const picked = await askWarehouse();
      if (!picked) return;
      setImportWarehouse(picked);
    }
    const path = await open({
      title: t("settings.previewTitle", {
        source: "Rebrickable",
        mode: t(listModeKey(rbMode)),
      }),
      multiple: false,
      filters: [{ name: "CSV", extensions: ["csv"] }],
    });
    if (!path || Array.isArray(path)) return;
    setBusy(true);
    try {
      const next = await previewRebrickableCsv(path, rbMode);
      setPreviewSource("rb");
      setPreview(next);
      setHideImportAgain(false);
      setMessage(
        t("settings.previewSummary", {
          mode: t(listModeKey(rbMode)),
          owned: next.ownedRows,
          items: next.itemsToCreate,
          wanted: next.wishlistRows,
          skipped: next.skippedRows,
        }),
      );
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
      setPreview(null);
    } finally {
      setBusy(false);
    }
  }

  async function onExportRebrickable() {
    const today = new Date().toISOString().slice(0, 10);
    const path = await save({
      title: t("settings.exportDialogTitle", {
        source: "Rebrickable",
        mode: t(listModeKey(rbMode)),
      }),
      defaultPath: `rebrickable-${modeSuffix(rbMode)}-${today}.csv`,
      filters: [{ name: "CSV", extensions: ["csv"] }],
    });
    if (!path) return;
    setBusy(true);
    try {
      const result = await exportRebrickableCsv(path, rbMode);
      setMessage(
        t("settings.exportOk", {
          source: "Rebrickable",
          mode: t(listModeKey(rbMode)),
          owned: result.ownedRows,
          wanted: result.wishlistRows,
          path: result.path,
        }),
      );
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onPreviewBricklink() {
    if (needsWarehouse(blMode)) {
      const picked = await askWarehouse();
      if (!picked) return;
      setImportWarehouse(picked);
    }
    const path = await open({
      title: t("settings.previewTitle", {
        source: "BrickLink",
        mode: t(listModeKey(blMode)),
      }),
      multiple: false,
      filters: [{ name: "XML", extensions: ["xml"] }],
    });
    if (!path || Array.isArray(path)) return;
    setBusy(true);
    try {
      const next = await previewBricklinkXml(path, blMode);
      setPreviewSource("bl");
      setPreview(next);
      setHideImportAgain(false);
      setMessage(
        t("settings.previewSummary", {
          mode: t(listModeKey(blMode)),
          owned: next.ownedRows,
          items: next.itemsToCreate,
          wanted: next.wishlistRows,
          skipped: next.skippedRows,
        }),
      );
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
      setPreview(null);
    } finally {
      setBusy(false);
    }
  }

  async function onExportBricklink() {
    const today = new Date().toISOString().slice(0, 10);
    const path = await save({
      title: t("settings.exportDialogTitle", {
        source: "BrickLink",
        mode: t(listModeKey(blMode)),
      }),
      defaultPath: `bricklink-${modeSuffix(blMode)}-${today}.xml`,
      filters: [{ name: "XML", extensions: ["xml"] }],
    });
    if (!path) return;
    setBusy(true);
    try {
      const result = await exportBricklinkXml(path, blMode);
      setMessage(
        t("settings.exportOk", {
          source: "BrickLink",
          mode: t(listModeKey(blMode)),
          owned: result.ownedRows,
          wanted: result.wishlistRows,
          path: result.path,
        }),
      );
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onSaveResetPassword() {
    setBusy(true);
    try {
      const pwd = newPassword;
      await setResetPassword(pwd, passwordConfigured ? oldPassword : null, null);
      setNewPassword("");
      setOldPassword("");
      setHintOk(null);
      setPasswordConfigured(true);
      setMessage(t("settings.passwordSaved"));
      setError(null);
    } catch (err) {
      const msg = errorMessage(err);
      setError(msg);
      await confirm({
        title: t("settings.badPasswordTitle"),
        message: msg,
        confirmLabel: t("common.ok"),
        hideCancel: true,
        danger: false,
      });
    } finally {
      setBusy(false);
    }
  }

  async function confirmWipe(): Promise<boolean | null> {
    const wipeDb = await confirm({
      title: t("settings.resetConfirmTitle"),
      message: t("settings.resetConfirmMessage"),
      confirmLabel: t("settings.resetConfirmYes"),
      cancelLabel: t("common.cancel"),
      danger: true,
    });
    if (!wipeDb) {
      setMessage(t("settings.resetCancelled"));
      return null;
    }
    const keepOrWipe = await confirm({
      title: t("settings.resetBackupsTitle"),
      message: t("settings.resetBackupsMessage"),
      confirmLabel: t("settings.resetBackupsYes"),
      cancelLabel: t("settings.resetBackupsNo"),
      danger: true,
    });
    return keepOrWipe === true;
  }

  async function afterWipe(deleteBackups: boolean) {
    setResetPasswordInput("");
    setMessage(
      deleteBackups ? t("settings.appResetWithBackups") : t("settings.appReset"),
    );
    setError(null);
    localStorage.removeItem("lego-warehouse-locale");
    localStorage.removeItem("lego-warehouse-stock-columns-v3");
    localStorage.removeItem("lego-warehouse-last-profile");
    saveDisplayName("");
    resetThemeAfterWipe();
    // relaunch() na Linuksie kończy proces i nie podnosi go z powrotem.
    window.location.reload();
  }

  async function onSaveHint() {
    setBusy(true);
    try {
      if (savedHint) await replaceResetHint(remindAnswer, hintQuestion, hintAnswer);
      else await saveResetHint(null, hintQuestion, hintAnswer);
      setSavedHint(hintQuestion.trim());
      setHintQuestion("");
      setHintAnswer("");
      setRemindAnswer("");
      setHintOk(null);
      setMessage(t("settings.saveHint"));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onRemindPassword() {
    setBusy(true);
    try {
      await recoverResetPassword(remindAnswer, remindPassword);
      setRemindAnswer("");
      setRemindPassword("");
      setPasswordConfigured(true);
      setMessage(t("settings.remindSaved"));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onRemindProfilePassword() {
    setBusy(true);
    try {
      const profile = await activeProfile();
      if (!profile) {
        setError(t("profiles.loadError"));
        return;
      }
      await recoverProfilePassword(profile.id, remindAnswer, profileRemindPassword);
      setProfileRemindPassword("");
      setMessage(t("settings.remindProfileSaved"));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onResetApp() {
    if (!passwordConfigured) {
      setError(t("settings.passwordNeeded"));
      return;
    }
    const deleteBackups = await confirmWipe();
    if (deleteBackups === null) return;
    setBusy(true);
    try {
      await resetApplication(resetPassword, deleteBackups);
      await afterWipe(deleteBackups);
    } catch (err) {
      const msg = errorMessage(err);
      setError(msg);
      await confirm({
        title: t("settings.badPasswordTitle"),
        message: msg,
        confirmLabel: t("common.ok"),
        hideCancel: true,
        danger: false,
      });
    } finally {
      setBusy(false);
    }
  }

  async function onUndoLastImport() {
    if (!lastImport?.purchaseId) return;
    setBusy(true);
    try {
      const undo = await undoCsvImport(lastImport.purchaseId);
      setMessage(
        t("msg.importUndo", {
          items: undo.itemsRemoved,
          products: undo.productsRemoved,
        }),
      );
      setLastImport(null);
      setError(null);
      await load();
      notifyDataChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {dialog}
      {minifigsJob ? (
        <BusyOverlay
          blocking={false}
          title={t("stock.fetchMinifigSku")}
          detail={t("settings.krMinifigsProgress", {
            sku: minifigsJob.sku,
            current: minifigsJob.current,
            total: minifigsJob.total,
          })}
          current={minifigsJob.current}
          total={minifigsJob.total}
          etaLabel={formatBusyEta(
            minifigsStarted.current,
            minifigsJob.current,
            minifigsJob.total,
            minifigsNow,
            (n) => t("api.eta", { n }),
            t("api.etaWait"),
          )}
          cancelLabel={t("api.cancel")}
          onCancel={() => {
            stopMinifigs.current = true;
            void requestApiCancel();
          }}
        />
      ) : busyDock ? (
        <BusyOverlay
          blocking={false}
          title={t("api.busyWork")}
          etaLabel={formatBusyEta(
            busyStarted.current,
            undefined,
            undefined,
            busyNow,
            (n) => t("api.eta", { n }),
            t("api.etaWait"),
          )}
        />
      ) : null}
      {warehouseAskOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) warehouseAsk.current?.(null);
          }}
        >
          <form
            className="app-card w-full max-w-md p-5"
            onMouseDown={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              const id = Number(warehouseAskChoice);
              if (!id) return;
              warehouseAsk.current?.(id);
            }}
          >
            <h3 className="font-semibold">{t("settings.askWarehouseTitle")}</h3>
            <p className="app-muted mt-1 text-sm">{t("settings.askWarehouseMsg")}</p>
            <select
              className="app-input mt-3"
              value={warehouseAskChoice}
              onChange={(e) => setWarehouseAskChoice(e.target.value)}
              required
            >
              <option value="">{t("settings.pickWarehouse")}</option>
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {locationLabel(location)}
                </option>
              ))}
            </select>
            <div className="mt-4 flex gap-2">
              <button type="submit" className="app-btn app-btn-primary">
                {t("common.save")}
              </button>
              <button
                type="button"
                className="app-btn app-btn-secondary"
                onClick={() => warehouseAsk.current?.(null)}
              >
                {t("common.cancel")}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      <StatusOk tone="error" text={error} onClose={() => setError(null)} />
      <StatusOk text={message} onClose={() => setMessage(null)} />

      <div className="settings-tabs" role="tablist" aria-label={t("nav.settings")}>
        {(
          [
            ["general", "settings.tabGeneral"],
            ["sales", "settings.tabSales"],
            ["catalog", "settings.tabCatalog"],
            ["security", "settings.tabSecurity"],
            ["data", "settings.tabData"],
          ] as const
        ).map(([id, key]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={settingsTab === id}
            className={settingsTab === id ? "is-active" : undefined}
            onClick={() => setSettingsTab(id)}
          >
            {t(key)}
          </button>
        ))}
      </div>

      <div className={settingsTab === "general" ? "grid gap-6 md:grid-cols-3" : "hidden"}>
      <SettingsFold title={t("settings.displayName")}>
        <label className="flex max-w-md flex-col gap-1 text-sm">
          <span className="app-muted">{t("setup.nick")}</span>
          <input
            className="app-input"
            value={displayName}
            maxLength={40}
            placeholder={t("settings.displayNamePlaceholder")}
            onChange={(e) => {
              const value = e.target.value.slice(0, 40);
              setDisplayName(value);
              saveDisplayName(value);
            }}
            onBlur={() => {
              void (async () => {
                const next = displayName.trim().slice(0, 40);
                if (!next) return;
                try {
                  const profile = await activeProfile();
                  if (profile && profile.name !== next) {
                    await renameProfile(profile.id, next);
                    notifyProfileChanged();
                  }
                  setDisplayName(next);
                  saveDisplayName(next);
                  setError(null);
                } catch (err) {
                  setError(errorMessage(err));
                  const profile = await activeProfile().catch(() => null);
                  const fallback = profile?.name || loadDisplayName();
                  setDisplayName(fallback);
                  saveDisplayName(fallback);
                }
              })();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
          />
          <span className="app-muted">{t("settings.displayNameHint")}</span>
        </label>
      </SettingsFold>

      <SettingsFold title={t("settings.language")}>
        <label className="flex max-w-md flex-col gap-1 text-sm">
          <span className="app-muted">{t("app.language")}</span>
          <select
            className="app-input"
            value={locale}
            onChange={(e) => setLocale(e.target.value as (typeof LOCALES)[number])}
          >
            {LOCALES.map((code) => (
              <option key={code} value={code}>
                {localeLabel(code)}
              </option>
            ))}
          </select>
        </label>
      </SettingsFold>

      <SettingsFold title={t("app.scale")}>
        <label className="flex max-w-md flex-col gap-1 text-sm">
          <span className="app-muted">{t("app.scale")}</span>
          <select
            className="app-input"
            value={String(uiScale)}
            onChange={(e) => {
              const raw = e.target.value;
              const value: UiScale = raw === "auto" ? "auto" : (Number(raw) as UiScale);
              saveUiScale(value);
              applyUiScale(value);
              setUiScale(value);
            }}
          >
            {UI_SCALES.map((value) => (
              <option key={String(value)} value={String(value)}>
                {value === "auto" ? t("app.scale.auto") : `${value}%`}
              </option>
            ))}
          </select>
        </label>
      </SettingsFold>

      <SettingsFold title={t("settings.navAutoClose")}>
        <label className="flex max-w-md items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={navAutoClose}
            onChange={(e) => {
              const value = e.target.checked;
              setNavAutoClose(value);
              saveNavAutoClose(value);
            }}
          />
          <span>{t("settings.navAutoClose")}</span>
        </label>
      </SettingsFold>

      <SettingsFold title={t("settings.autoDashboard")}>
        <label className="flex max-w-md items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={autoDashboard}
            onChange={(e) => {
              const value = e.target.checked;
              setAutoDashboard(value);
              saveAutoDashboard(value);
            }}
          />
          <span>{t("settings.autoDashboard")}</span>
        </label>
      </SettingsFold>
      </div>

      <div className={settingsTab === "sales" ? "grid gap-6 md:grid-cols-3" : "hidden"}>
      <div className="md:col-span-3">
      <SettingsFold title={t("settings.seller")}>
        <p className="app-muted text-sm">{t("settings.sellerHint")}</p>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {(
            [
              ["name", t("settings.sellerName")],
              ["nip", t("field.nip")],
              ["phone", t("field.phone")],
              ["email", t("field.email")],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex flex-col gap-1 text-sm">
              <span className="app-muted">{label}</span>
              <input
                className="app-input"
                value={seller[key]}
                onChange={(e) => {
                  const next = { ...seller, [key]: e.target.value };
                  setSeller(next);
                  void setSellerProfile(next);
                }}
              />
            </label>
          ))}
          <AddressFields
            value={{
              street: seller.street,
              postalCode: seller.postalCode,
              city: seller.city,
              country: seller.country,
            }}
            onChange={(next) => {
              const profile = { ...seller, ...next };
              setSeller(profile);
              void setSellerProfile(profile);
            }}
          />
        </div>
      </SettingsFold>
      </div>

      <SettingsFold title={t("setup.accounting")}>
        <p className="app-muted text-sm">{t("setup.accountingHint")}</p>
        <label className="mt-3 flex max-w-md items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={accCfg?.originPl ?? false}
            onChange={(e) => {
              const originPl = e.target.checked;
              void setAccountingConfig({
                originPl,
                accountingEnabled: originPl ? (accCfg?.accountingEnabled ?? true) : false,
              })
                .then((next) => {
                  setAccCfg(next);
                  notifyDataChanged();
                })
                .catch((err) => setError(errorMessage(err)));
            }}
          />
          <span>{t("acc.originPl")}</span>
        </label>
        <label className="mt-3 flex max-w-md items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={accCfg?.accountingEnabled ?? false}
            disabled={!accCfg?.originPl}
            onChange={(e) => {
              void setAccountingConfig({ accountingEnabled: e.target.checked })
                .then((next) => {
                  setAccCfg(next);
                  notifyDataChanged();
                })
                .catch((err) => setError(errorMessage(err)));
            }}
          />
          <span>{t("acc.enable")}</span>
        </label>
      </SettingsFold>

      <SettingsFold title={t("settings.currency")}>
        <p className="app-muted text-sm">{t("settings.currencyHint")}</p>
        <label className="mt-3 flex max-w-md flex-col gap-1 text-sm">
          <span className="app-muted">{t("settings.bookCurrency")}</span>
          <select
            className="app-input"
            value={bookCurrency}
            onChange={(e) => {
              const code = e.target.value as Currency;
              setBookCurrency(code);
              if (!fxEnabled) setDisplayCurrency(code);
            }}
          >
            {CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {code} ({currencySuffix(code)})
              </option>
            ))}
          </select>
        </label>
        <label className="mt-3 flex max-w-md items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={fxEnabled}
            onChange={(e) => setFxEnabled(e.target.checked)}
          />
          <span>
            {t("settings.fx")}
            <span className="app-muted mt-1 block">{t("settings.fxHint")}</span>
          </span>
        </label>
        {fxEnabled ? (
          <>
            <label className="mt-3 flex max-w-md flex-col gap-1 text-sm">
              <span className="app-muted">{t("settings.displayCurrency")}</span>
              <select
                className="app-input"
                value={displayCurrency}
                onChange={(e) => setDisplayCurrency(e.target.value as Currency)}
              >
                {CURRENCIES.map((code) => (
                  <option key={code} value={code}>
                    {code} ({currencySuffix(code)})
                  </option>
                ))}
              </select>
            </label>
            <label className="mt-3 flex max-w-md flex-col gap-1 text-sm">
              <span className="app-muted">{t("settings.fxInterval")}</span>
              <select
                className="app-input"
                value={fxIntervalMin}
                onChange={(e) => setFxIntervalMin(Number(e.target.value) as (typeof FX_INTERVALS)[number])}
              >
                {FX_INTERVALS.map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {t(`settings.fxInterval.${minutes}` as "settings.fxInterval.15")}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : null}
        {fxEnabled && displayCurrency !== bookCurrency && fxRate != null ? (
          <p className="app-muted mt-2 text-sm">
            {t("settings.fxRate", {
              from: bookCurrency,
              to: displayCurrency,
              rate: fxRate.toFixed(4).replace(".", ","),
              date: fxDate ?? "—",
            })}
          </p>
        ) : null}
        <StatusOk className="mt-2" tone="error" text={fxError} onClose={() => setFxError(null)} />
      </SettingsFold>

      <div className="md:col-span-3">
      <SettingsFold title={t("settings.channels")}>
        <p className="app-muted text-sm">{t("settings.channelsHint")}</p>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {SALES_CHANNEL_PROPOSALS.filter(
            (name) =>
              !salesChannels.channels.some((row) => row.toLowerCase() === name.toLowerCase()) &&
              !salesChannels.rejected.some((row) => row.toLowerCase() === name.toLowerCase()),
          ).map((name) => (
            <div key={name} className="flex min-w-0 items-center justify-between gap-2 text-sm">
              <span className="truncate">{name}</span>
              <div className="flex gap-1">
                <button
                  type="button"
                  className="app-btn app-btn-secondary px-2"
                  title={t("settings.channelYes")}
                  aria-label={t("settings.channelYes")}
                  onClick={() => {
                    void setSalesChannels({
                      decided: true,
                      channels: [...salesChannels.channels, name],
                      rejected: salesChannels.rejected,
                    })
                      .then((next) => {
                        setSalesChannelsState(next);
                        notifyDataChanged();
                      })
                      .catch((err) => setError(errorMessage(err)));
                  }}
                >
                  ✓
                </button>
                <button
                  type="button"
                  className="app-btn app-btn-secondary px-2"
                  title={t("settings.channelNo")}
                  aria-label={t("settings.channelNo")}
                  onClick={() => {
                    void setSalesChannels({
                      decided: true,
                      channels: salesChannels.channels,
                      rejected: [...salesChannels.rejected, name],
                    })
                      .then((next) => {
                        setSalesChannelsState(next);
                        notifyDataChanged();
                      })
                      .catch((err) => setError(errorMessage(err)));
                  }}
                >
                  ×
                </button>
              </div>
            </div>
          ))}
          {salesChannels.channels.map((name) => (
            <div key={name} className="flex min-w-0 items-center justify-between gap-2 text-sm">
              <span className="truncate">{name}</span>
              <button
                type="button"
                className="app-btn app-btn-secondary px-2"
                onClick={() => {
                  void setSalesChannels({
                    decided: true,
                    channels: salesChannels.channels.filter((row) => row !== name),
                    rejected: salesChannels.rejected,
                  })
                    .then((next) => {
                      setSalesChannelsState(next);
                      notifyDataChanged();
                    })
                    .catch((err) => setError(errorMessage(err)));
                }}
              >
                {t("common.delete")}
              </button>
            </div>
          ))}
        </div>
        <div className="mt-3 flex max-w-md gap-2">
          <input
            className="app-input"
            value={channelDraft}
            maxLength={40}
            placeholder={t("settings.channelAdd")}
            onChange={(e) => setChannelDraft(e.target.value)}
          />
          <button
            type="button"
            className="app-btn app-btn-secondary"
            disabled={channelDraft.trim().length === 0}
            onClick={() => {
              const name = channelDraft.trim();
              void setSalesChannels({
                decided: true,
                channels: [...salesChannels.channels, name],
                rejected: salesChannels.rejected.filter(
                  (row) => row.toLowerCase() !== name.toLowerCase(),
                ),
              })
                .then((next) => {
                  setSalesChannelsState(next);
                  setChannelDraft("");
                  notifyDataChanged();
                })
                .catch((err) => setError(errorMessage(err)));
            }}
          >
            {t("common.add")}
          </button>
        </div>
      </SettingsFold>
      </div>
      </div>

      <div className={settingsTab === "catalog" ? "flex flex-col gap-6" : "hidden"}>
      <div className="grid gap-6 md:grid-cols-2">
      <SettingsFold title={t("settings.launchFetch")}>
        <p className="app-muted text-sm">{t("settings.launchFetchHint")}</p>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={launchFetch.prices}
            onChange={(e) => {
              const next = { ...launchFetch, prices: e.target.checked };
              setLaunchFetch(next);
              saveLaunchFetch(next);
            }}
          />
          {t("settings.launchFetchPrices")}
        </label>
        <label className="mt-2 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={launchFetch.photos}
            onChange={(e) => {
              const next = { ...launchFetch, photos: e.target.checked };
              setLaunchFetch(next);
              saveLaunchFetch(next);
            }}
          />
          {t("settings.launchFetchPhotos")}
        </label>
      </SettingsFold>

      <SettingsFold title={t("settings.apiCap")}>
        <p className="app-muted text-sm">{t("settings.apiCapHint")}</p>
        <label className="mt-3 flex max-w-md flex-col gap-1 text-sm">
          <span className="app-muted">{t("settings.apiCap")}</span>
          <select
            className="app-input"
            value={apiCap}
            onChange={(e) => {
              const pct = Number(e.target.value);
              setApiCap(pct);
              void setApiQuotaCap(pct).then(setApiCap).catch((err: unknown) => {
                setError(errorMessage(err));
              });
            }}
          >
            {[50, 60, 70, 80, 90, 100].map((pct) => (
              <option key={pct} value={pct}>
                {pct}%
              </option>
            ))}
          </select>
        </label>
      </SettingsFold>

      <SettingsFold title={t("settings.priceRefresh")}>
        <p className="app-muted text-sm">{t("settings.priceRefreshHint")}</p>
        <label className="mt-3 flex max-w-md flex-col gap-1 text-sm">
          <span className="app-muted">{t("settings.priceRefresh")}</span>
          <select
            className="app-input"
            value={priceRefresh}
            onChange={(e) => {
              const value = Number(e.target.value);
              if (!isPriceRefreshInterval(value)) return;
              setPriceRefresh(value);
              savePriceRefreshInterval(value);
            }}
          >
            {PRICE_REFRESH_INTERVALS.map((minutes) => (
              <option key={minutes} value={minutes}>
                {t(`settings.priceRefresh.${minutes}` as "settings.priceRefresh.0")}
              </option>
            ))}
          </select>
        </label>
        <p className="app-muted mt-4 text-sm">{t("settings.accountProbeHint")}</p>
        <label className="mt-3 flex max-w-md flex-col gap-1 text-sm">
          <span className="app-muted">{t("settings.accountProbe")}</span>
          <select
            className="app-input"
            value={accountProbe}
            onChange={(e) => {
              const value = Number(e.target.value);
              if (!isAccountProbeInterval(value)) return;
              setAccountProbe(value);
              saveAccountProbeInterval(value);
            }}
          >
            {ACCOUNT_PROBE_INTERVALS.map((minutes) => (
              <option key={minutes} value={minutes}>
                {t(`settings.priceRefresh.${minutes}` as "settings.priceRefresh.0")}
              </option>
            ))}
          </select>
        </label>
      </SettingsFold>

      <SettingsFold title={t("settings.skuCatalog")}>
        <p className="app-muted text-sm">{t("settings.skuCatalogHint")}</p>
        <label className="mt-3 flex max-w-md flex-col gap-1 text-sm">
          <span className="app-muted">{t("settings.skuTarget")}</span>
          <select
            className="app-input"
            value={skuLink}
            onChange={(e) => {
              const value = e.target.value as SkuLinkTarget;
              setSkuLink(value);
              saveSkuLinkTarget(value);
              setMessage(
                value === "ask"
                  ? t("settings.skuOpensAsk")
                  : value === "rebrickable"
                    ? t("settings.skuOpensRb")
                    : value === "brickowl"
                      ? t("settings.skuOpensBo")
                      : t("settings.skuOpensBl"),
              );
            }}
          >
            <option value="bricklink">BrickLink</option>
            <option value="rebrickable">Rebrickable</option>
            <option value="brickowl">BrickOwl</option>
            <option value="ask">{t("settings.skuOpensAsk")}</option>
          </select>
        </label>
      </SettingsFold>
      </div>

      <AccountsConnectSection onChanged={refreshAccounts} />

      {lastImport?.purchaseId ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => void onUndoLastImport()}
          className="app-btn app-btn-danger"
        >
          {t("settings.undoImport")}
        </button>
      ) : null}

      <div className="grid gap-6 md:grid-cols-3">
      <ExchangeSection
        title="KlockoRadar"
        hint={t("settings.hintKr")}
        mode={krMode}
        onModeChange={setKrMode}
        radioName="kr-mode"
        busy={busy}
        onImport={() => void onPickCsvPreview()}
        onExport={() => void onExportCsv()}
        importLabel={t("settings.exchangePreview", { mode: t(listModeKey(krMode)) })}
        exportLabel={t("settings.exchangeExport", { mode: t(listModeKey(krMode)) })}
        extra={
          <MinifigsImportToggle checked={krAddMinifigs} onChange={setKrAddMinifigs} />
        }
      />

      <ExchangeSection
        title="BrickLink"
        hint={t("settings.hintBl")}
        mode={blMode}
        onModeChange={setBlMode}
        radioName="bl-mode"
        busy={busy}
        onImport={() => void onPreviewBricklink()}
        onExport={() => void onExportBricklink()}
        importLabel={t("settings.exchangePreview", { mode: t(listModeKey(blMode)) })}
        exportLabel={t("settings.exchangeExport", { mode: t(listModeKey(blMode)) })}
        extra={
          <MinifigsImportToggle checked={blAddMinifigs} onChange={setBlAddMinifigs} />
        }
      />

      <ExchangeSection
        title="Rebrickable"
        hint={t("settings.hintRb")}
        mode={rbMode}
        onModeChange={setRbMode}
        radioName="rb-mode"
        busy={busy}
        onImport={() => void onPreviewRebrickable()}
        onExport={() => void onExportRebrickable()}
        importLabel={t("settings.exchangePreview", { mode: t(listModeKey(rbMode)) })}
        exportLabel={t("settings.exchangeExport", { mode: t(listModeKey(rbMode)) })}
        extra={
          <MinifigsImportToggle checked={rbAddMinifigs} onChange={setRbAddMinifigs} />
        }
      />
      </div>

      {preview ? (
        <section ref={previewSectionRef} className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="app-muted text-sm">
              {t("settings.previewPathLabel")}{" "}
              <span className="break-all text-[var(--text)]">{preview.path}</span>
              {preview.alreadyImported && !hideImportAgain ? (
                <StatusOk
                  className="mt-2"
                  tone="error"
                  text={t("settings.importAgainMessage")}
                  onClose={() => setHideImportAgain(true)}
                />
              ) : null}
            </div>
            <div className="flex flex-col items-stretch gap-2 sm:items-end">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={importFree}
                  onChange={(e) => setImportFree(e.target.checked)}
                />
                {t("field.receivedFree")}
              </label>
              <MinifigsImportToggle
                checked={
                  previewSource === "bl"
                    ? blAddMinifigs
                    : previewSource === "rb"
                      ? rbAddMinifigs
                      : krAddMinifigs
                }
                onChange={
                  previewSource === "bl"
                    ? setBlAddMinifigs
                    : previewSource === "rb"
                      ? setRbAddMinifigs
                      : setKrAddMinifigs
                }
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onConfirmImport()}
                  className="app-btn app-btn-primary"
                >
                  {t("common.confirm")} ({t(listModeKey(previewMode()))})
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={onCancelPreview}
                  className="app-btn app-btn-secondary"
                >
                  {t("common.cancel")}
                </button>
              </div>
            </div>
          </div>

          <div className="app-table-wrap">
            <table className="app-table">
              <thead>
                <tr>
                  <th className="px-3 py-2 font-medium">{t("field.sku")}</th>
                  <th className="px-3 py-2 font-medium">{t("field.name")}</th>
                  <th className="px-3 py-2 font-medium">{t("field.series")}</th>
                  <th className="px-3 py-2 font-medium">{t("field.qty")}</th>
                  <th className="px-3 py-2 font-medium">{t("field.totalPrice")}</th>
                  <th className="px-3 py-2 font-medium">{t("field.date")}</th>
                  <th className="px-3 py-2 font-medium">{t("field.source")}</th>
                  <th className="px-3 py-2 font-medium">{t("field.status")}</th>
                  <th className="px-3 py-2 font-medium">{t("field.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((row, index) => (
                  <tr key={`${row.sku}-${index}`}>
                    <td className="px-3 py-2 font-medium">{row.sku || "—"}</td>
                    <td className="px-3 py-2">{row.name || "—"}</td>
                    <td className="px-3 py-2">{row.series ?? "—"}</td>
                    <td className="px-3 py-2">
                      {row.rowType === "owned"
                        ? `${row.qty} (S${row.sealedQty}/Z${row.builtQty})`
                        : row.qty > 0
                          ? String(row.qty)
                          : "—"}
                    </td>
                    <td className="px-3 py-2">
                      {row.rowType === "owned" ? format(row.totalPriceGrosze) : "—"}
                    </td>
                    <td className="px-3 py-2">
                      {row.purchaseDate ? formatDate(row.purchaseDate) : "—"}
                    </td>
                    <td className="px-3 py-2">{row.store ?? "—"}</td>
                    <td className="px-3 py-2">
                      {row.rowType === "skipped"
                        ? "—"
                        : row.productExists
                          ? t("settings.previewExists")
                          : t("settings.previewNew")}
                    </td>
                    <td className="px-3 py-2">{t(actionLabelKey(row.action))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
      </div>

      <div className={settingsTab === "security" ? "flex flex-col gap-6" : "hidden"}>
      <SettingsFold
        title={t("settings.passwordReset")}
        info={`${t("settings.passwordResetHint")} ${t("settings.resetUsesCurrent")}`}
        danger
      >
        <div className="grid gap-4 lg:grid-cols-3">
          <section className="flex flex-col gap-3">
            <div className="flex flex-col gap-2">
              <p className="inline-flex items-center gap-2 font-medium">
                {t("profiles.passwordTitle")}
                <InfoHover text={t("profiles.passwordHint")} />
              </p>
              <ProfilePasswordPanel onSwitchProfile={onSwitchProfile} />
            </div>
            <div className="flex flex-col gap-2">
              <p className="font-medium">{t("settings.resetPasswordCol")}</p>
              {passwordConfigured ? (
                <input
                  type="password"
                  className="app-input"
                  placeholder={t("settings.oldPassword")}
                  value={oldPassword}
                  onChange={(e) => setOldPassword(e.target.value)}
                />
              ) : null}
              <input
                type="password"
                className="app-input"
                placeholder={
                  passwordConfigured
                    ? t("settings.newPasswordPlaceholder")
                    : t("settings.setPasswordPlaceholder")
                }
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
              <button
                type="button"
                disabled={
                  busy ||
                  newPassword.trim().length < 8 ||
                  (passwordConfigured && oldPassword.trim().length === 0)
                }
                onClick={() => void onSaveResetPassword()}
                className="app-btn app-btn-secondary"
              >
                {passwordConfigured ? t("settings.changePassword") : t("settings.savePassword")}
              </button>
            </div>
          </section>
          <section className="flex flex-col gap-2">
            <p className="font-medium">{t("settings.hintCol")}</p>
            {savedHint ? (
              <>
                <p className="text-sm font-medium">{savedHint}</p>
                <div className="flex items-center gap-2">
                  <input
                    className="app-input min-w-0 flex-1"
                    placeholder={t("setup.hintAnswer")}
                    value={remindAnswer}
                    onChange={(e) => setRemindAnswer(e.target.value)}
                    autoComplete="off"
                  />
                  <span
                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center"
                    style={{ color: hintOk ? "var(--ok)" : "var(--danger)" }}
                    role={hintOk === null ? undefined : "img"}
                    aria-label={
                      hintOk === null
                        ? undefined
                        : t(hintOk ? "settings.hintAnswerOk" : "settings.hintAnswerBad")
                    }
                    title={
                      hintOk === null
                        ? undefined
                        : t(hintOk ? "settings.hintAnswerOk" : "settings.hintAnswerBad")
                    }
                  >
                    {hintOk === true ? (
                      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
                        <path
                          d="M4 10.5 8.2 14.5 16 6"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                        />
                      </svg>
                    ) : hintOk === false ? (
                      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
                        <path
                          d="M5 5 15 15 M15 5 5 15"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                        />
                      </svg>
                    ) : null}
                  </span>
                </div>
                {hintOk === true ? (
                  <>
                    <details className="rounded-xl border border-[var(--border)] p-3">
                      <summary className="cursor-pointer font-medium">{t("settings.changeHint")}</summary>
                      <div className="mt-2 flex flex-col gap-2">
                        <input
                          className="app-input"
                          placeholder={t("setup.hintQuestion")}
                          value={hintQuestion}
                          onChange={(e) => setHintQuestion(e.target.value)}
                        />
                        <input
                          className="app-input"
                          placeholder={t("setup.hintAnswer")}
                          value={hintAnswer}
                          onChange={(e) => setHintAnswer(e.target.value)}
                          autoComplete="off"
                        />
                        <button
                          type="button"
                          disabled={
                            busy ||
                            hintQuestion.trim().length < 3 ||
                            hintAnswer.trim().length < 3
                          }
                          onClick={() => void onSaveHint()}
                          className="app-btn app-btn-secondary"
                        >
                          {t("settings.saveHint")}
                        </button>
                      </div>
                    </details>
                    <details className="rounded-xl border border-[var(--border)] p-3">
                      <summary className="cursor-pointer font-medium">{t("settings.changeProfileByHint")}</summary>
                      <div className="mt-2 flex flex-col gap-2">
                        <input
                          type="password"
                          className="app-input"
                          placeholder={t("profiles.newPassword")}
                          value={profileRemindPassword}
                          onChange={(e) => setProfileRemindPassword(e.target.value)}
                        />
                        <button
                          type="button"
                          className="app-btn app-btn-secondary"
                          disabled={busy || profileRemindPassword.trim().length < 8}
                          onClick={() => void onRemindProfilePassword()}
                        >
                          {t("settings.remindProfilePassword")}
                        </button>
                      </div>
                    </details>
                    <details className="rounded-xl border border-[var(--border)] p-3">
                      <summary className="cursor-pointer font-medium">{t("settings.changeResetByHint")}</summary>
                      <div className="mt-2 flex flex-col gap-2">
                        <input
                          type="password"
                          className="app-input"
                          placeholder={t("settings.remindNew")}
                          value={remindPassword}
                          onChange={(e) => setRemindPassword(e.target.value)}
                        />
                        <button
                          type="button"
                          className="app-btn app-btn-secondary"
                          disabled={busy || remindPassword.trim().length < 8}
                          onClick={() => void onRemindPassword()}
                        >
                          {t("settings.remindResetPassword")}
                        </button>
                      </div>
                    </details>
                  </>
                ) : null}
              </>
            ) : (
              <>
                <p className="app-muted text-sm">{t("settings.remindNoQuestion")}</p>
                <input
                  className="app-input"
                  placeholder={t("setup.hintQuestion")}
                  value={hintQuestion}
                  onChange={(e) => setHintQuestion(e.target.value)}
                />
                <input
                  className="app-input"
                  placeholder={t("setup.hintAnswer")}
                  value={hintAnswer}
                  onChange={(e) => setHintAnswer(e.target.value)}
                  autoComplete="off"
                />
                <button
                  type="button"
                  disabled={
                    busy ||
                    hintQuestion.trim().length < 3 ||
                    hintAnswer.trim().length < 3
                  }
                  onClick={() => void onSaveHint()}
                  className="app-btn app-btn-secondary"
                >
                  {t("settings.saveHint")}
                </button>
              </>
            )}
          </section>
          <section className="flex flex-col gap-2">
            <p className="font-medium">{t("settings.resetCol")}</p>
            <input
              type="password"
              className="app-input"
              placeholder={t("settings.resetPasswordPlaceholder")}
              value={resetPassword}
              onChange={(e) => setResetPasswordInput(e.target.value)}
            />
            <button
              type="button"
              disabled={busy || !passwordConfigured || resetPassword.trim().length < 8}
              onClick={() => void onResetApp()}
              className="app-btn app-btn-danger"
            >
              {t("settings.resetApp")}
            </button>
          </section>
        </div>
      </SettingsFold>
      </div>

      <div className={settingsTab === "data" ? "flex flex-col gap-6" : "hidden"}>
      <SettingsFold title={t("settings.backups")}>
        <div className="grid gap-4 md:grid-cols-2">
          <section className="flex flex-col gap-2">
            <p className="inline-flex items-center gap-2 font-medium">
              {t("settings.backupKeep")}
              <InfoHover text={t("settings.backupKeepHint")} />
            </p>
            <select
              className="app-input"
              value={backupKeep}
              onChange={(e) => {
                const value = Number(e.target.value) as BackupKeep;
                setBackupKeepState(value);
                void setBackupKeep(value);
              }}
            >
              {BACKUP_KEEP_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {t(`settings.backupKeep.${n}` as "settings.backupKeep.0")}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onLocalBackup()}
              className="app-btn app-btn-secondary w-fit"
            >
              {t("settings.createLocalBackup")}
            </button>
          </section>
          <section className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void onExport()}
                className="app-btn app-btn-secondary"
              >
                {t("settings.exportDb")}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onRestoreFromFile()}
                className="app-btn app-btn-secondary"
              >
                {t("settings.restore")}…
              </button>
              <InfoHover text={t("setup.restoreFileHint")} />
            </div>
            <label className="flex flex-col gap-1 text-sm">
              <span className="inline-flex items-center gap-2 app-muted">
                {t("profiles.passwordTitle")}
                <InfoHover text={t("setup.restorePasswordHint")} />
              </span>
              <input
                type="password"
                className="app-input"
                value={backupPassword}
                onChange={(e) => setBackupPassword(e.target.value)}
              />
            </label>
          </section>
        </div>
      <div className="app-table-wrap mt-3">
        <div className="flex flex-wrap items-center justify-end gap-2 border-b border-[var(--border)] bg-[var(--surface-2)] px-4 py-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="app-btn app-btn-secondary text-sm"
              disabled={busy || pagedBackups.length === 0}
              onClick={toggleAllBackups}
            >
              {pagedBackups.length > 0 && pagedSelected.length === pagedBackups.length
                ? t("settings.clearSelection")
                : t("settings.selectAll")}
            </button>
            <button
              type="button"
              className="app-btn app-btn-secondary text-sm text-[var(--danger)]"
              disabled={busy || selectedBackups.length === 0}
              onClick={() => void onDeleteSelectedBackups()}
            >
              {t("settings.deleteSelected")}
              {selectedBackups.length > 0 ? ` (${selectedBackups.length})` : ""}
            </button>
          </div>
        </div>
        <table className="app-table">
          <thead>
            <tr>
              <th className="w-10 px-3 py-2 font-medium">
                <input
                  type="checkbox"
                  checked={
                    pagedBackups.length > 0 && pagedSelected.length === pagedBackups.length
                  }
                  disabled={busy || pagedBackups.length === 0}
                  onChange={toggleAllBackups}
                  aria-label={t("settings.selectAll")}
                />
              </th>
              <th className="px-3 py-2 font-medium">{t("field.file")}</th>
              <th className="px-3 py-2 font-medium">{t("field.size")}</th>
              <th className="px-3 py-2 font-medium">{t("field.date")}</th>
              <th className="px-3 py-2 font-medium">{t("field.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {pagedBackups.length === 0 ? (
              <tr>
                <td colSpan={5} className="app-muted px-3 py-4">
                  {t("common.empty")}
                </td>
              </tr>
            ) : (
              pagedBackups.map((backup) => (
                <tr key={backup.path}>
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={selectedBackups.includes(backup.path)}
                      disabled={busy}
                      onChange={() => toggleBackup(backup.path)}
                      aria-label={backup.fileName}
                    />
                  </td>
                  <td className="px-3 py-2">{backup.fileName}</td>
                  <td className="px-3 py-2">{formatBackupSize(backup.sizeBytes)}</td>
                  <td className="px-3 py-2">{formatBackupTime(backup.modifiedUnix)}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-3">
                      <button
                        type="button"
                        className="text-[var(--accent)] hover:underline disabled:opacity-50"
                        disabled={busy}
                        onClick={() => void restoreFromPath(backup.path)}
                      >
                        {t("settings.restore")}
                      </button>
                      <button
                        type="button"
                        className="text-[var(--danger)] hover:underline disabled:opacity-50"
                        disabled={busy}
                        onClick={() => void onDeleteBackup(backup.path, backup.fileName)}
                      >
                        {t("settings.deleteBackup")}
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] px-4 py-3 text-sm">
          <label className="flex items-center gap-2">
            <span className="app-muted">{t("settings.backupsPerPage")}</span>
            <select
              className="app-input w-20"
              value={backupPageSize}
              onChange={(e) => {
                const size = Number(e.target.value);
                setBackupPageSize(size);
                setBackupPage(0);
                localStorage.setItem("lego-warehouse-backups-page-size", String(size));
              }}
            >
              {[5, 10, 25, 50].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="app-btn app-btn-secondary"
              disabled={backupPageSafe <= 0}
              onClick={() => setBackupPage((p) => Math.max(0, p - 1))}
            >
              {t("common.back")}
            </button>
            <span className="app-muted">
              {t("settings.backupsPage", {
                current: String(backupPageSafe + 1),
                total: String(backupPageCount),
              })}
            </span>
            <button
              type="button"
              className="app-btn app-btn-secondary"
              disabled={backupPageSafe >= backupPageCount - 1}
              onClick={() => setBackupPage((p) => p + 1)}
            >
              {t("common.next")}
            </button>
          </div>
        </div>
      </div>
      </SettingsFold>

      <SettingsFold title={t("settings.dataFiles")}>
        <div className="mt-3">
          <DataPathsMode
            mode={pathsMode}
            onMode={setPathsMode}
            root={dataRoot}
            onPickRoot={() => void onPickDataRoot()}
            disabled={busy}
          />
        </div>
        {pathsMode === "manual" ? (
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {(
            [
              ["db", t("settings.dbFile"), paths?.dbPath, () => void onPickDataPath("db"), t("setup.pickFolder")],
              ["secrets", t("settings.secretsDir"), paths?.secretsDir, () => void onPickDataPath("secrets"), t("setup.pickFolder")],
              ["backups", t("settings.backupsDir"), paths?.backupsDir, () => void onPickDataPath("backups"), t("settings.pickBackupDir")],
              ["images", t("settings.catalogImagesDir"), paths?.catalogImagesDir, () => void onPickCatalogImagesDir(), t("setup.pickFolder")],
              ["docs", t("settings.accountingDocsDir"), paths?.accountingDocsDir, () => void onPickAccountingDocsDir(), t("setup.pickFolder")],
            ] as const
          ).map(([id, title, value, onPick, pickLabel]) => (
            <div key={id} className="app-card p-3">
              <p className="text-sm font-medium">{title}</p>
              {value ? (
                <button
                  type="button"
                  className="mt-1 break-all text-left text-xs underline"
                  disabled={busy}
                  onClick={() => {
                    void openDataLocation(id).catch((err) => setError(errorMessage(err)));
                  }}
                >
                  {value}
                </button>
              ) : (
                <p className="mt-1 break-all text-xs app-muted">—</p>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="app-btn app-btn-secondary"
                  disabled={busy || !value}
                  onClick={() => {
                    void openDataLocation(id).catch((err) => setError(errorMessage(err)));
                  }}
                >
                  {t("settings.openFolder")}
                </button>
                <button
                  type="button"
                  className="app-btn app-btn-secondary"
                  disabled={busy}
                  onClick={onPick}
                >
                  {pickLabel}
                </button>
              </div>
            </div>
          ))}
        </div>
        ) : null}
      </SettingsFold>

      <SettingsFold
        title={
          <span className="inline-flex items-center gap-2">
            <WarnIcon />
            {t("settings.appFiles")}
          </span>
        }
        danger
        defaultOpen={false}
      >
        {hideAppFilesHint ? null : (
          <StatusOk
            className="mt-2"
            tone="error"
            text={t("settings.appFilesHint")}
            onClose={() => setHideAppFilesHint(true)}
          />
        )}
        <label className="mt-3 flex max-w-md flex-col gap-1 text-sm">
          <span className="app-muted">{t("settings.resetPasswordCol")}</span>
          <input
            type="password"
            className="app-input"
            placeholder={t("settings.resetPasswordPlaceholder")}
            value={appFilesPassword}
            onChange={(e) => setAppFilesPassword(e.target.value)}
          />
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className="app-btn app-btn-secondary"
          disabled={busy || appFiles.length === 0}
          onClick={() => {
            const paths = appFiles.map((file) => file.path);
            const allOn =
              paths.length > 0 && paths.every((path) => selectedAppFiles.includes(path));
            setSelectedAppFiles(allOn ? [] : paths);
          }}
        >
          {appFiles.length > 0 && selectedAppFiles.length === appFiles.length
            ? t("settings.clearSelection")
            : t("settings.selectAll")}
        </button>
        <button
          type="button"
          className="app-btn app-btn-danger"
          disabled={
            busy ||
            selectedAppFiles.length === 0 ||
            !passwordConfigured ||
            appFilesPassword.trim().length < 8
          }
          onClick={() => {
            void (async () => {
              if (!passwordConfigured) {
                setError(t("settings.passwordNeeded"));
                return;
              }
              const picked = appFiles.filter((file) => selectedAppFiles.includes(file.path));
              if (picked.length === 0) return;
              const ok = await confirm({
                title: t("settings.deleteSelected"),
                message: t("settings.deleteSelectedAppFilesMsg", { count: picked.length }),
                confirmLabel: t("common.delete"),
                danger: true,
              });
              if (!ok) return;
              setBusy(true);
              try {
                for (const file of picked) {
                  await deleteAppFile(file.path, appFilesPassword);
                }
                if (
                  picked.some(
                    (file) =>
                      file.path === paths?.dbPath ||
                      file.name === "account.key" ||
                      file.name === "profiles.json",
                  )
                ) {
                  window.location.reload();
                  return;
                }
                setSelectedAppFiles([]);
                await load();
              } catch (err) {
                setError(errorMessage(err));
                await load();
              } finally {
                setBusy(false);
              }
            })();
          }}
        >
          {t("settings.deleteSelected")}
          {selectedAppFiles.length > 0 ? ` (${selectedAppFiles.length})` : ""}
        </button>
        <button
          type="button"
          className="app-btn app-btn-danger"
          disabled={busy || !passwordConfigured || appFilesPassword.trim().length < 8}
          onClick={() => {
            void (async () => {
              if (!passwordConfigured) {
                setError(t("settings.passwordNeeded"));
                return;
              }
              const ok = await confirm({
                title: t("settings.deleteAllAppFiles"),
                message: t("settings.deleteAllAppFilesMsg"),
                confirmLabel: t("common.delete"),
                danger: true,
              });
              if (!ok) return;
              setBusy(true);
              try {
                await deleteAllAppFiles(appFilesPassword);
                window.location.reload();
              } catch (err) {
                setError(errorMessage(err));
              } finally {
                setBusy(false);
              }
            })();
          }}
        >
          {t("settings.deleteAllAppFiles")}
        </button>
        </div>
        <ul className="mt-3 flex flex-col gap-2">
          {appFiles.map((file) => (
            <li key={file.path} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <label className="flex min-w-0 flex-1 items-center gap-2">
                <input
                  type="checkbox"
                  checked={selectedAppFiles.includes(file.path)}
                  disabled={busy}
                  aria-label={file.name}
                  onChange={() =>
                    setSelectedAppFiles((current) =>
                      current.includes(file.path)
                        ? current.filter((path) => path !== file.path)
                        : [...current, file.path],
                    )
                  }
                />
                <span className="break-all">{file.path}</span>
              </label>
              <button
                type="button"
                className="app-btn app-btn-danger"
                disabled={busy || !passwordConfigured || appFilesPassword.trim().length < 8}
                onClick={() => {
                  void (async () => {
                    if (!passwordConfigured) {
                      setError(t("settings.passwordNeeded"));
                      return;
                    }
                    const ok = await confirm({
                      title: t("settings.deleteAppFile"),
                      message: t("settings.deleteAppFileMsg", { name: file.name }),
                      confirmLabel: t("common.delete"),
                      danger: true,
                    });
                    if (!ok) return;
                    setBusy(true);
                    try {
                      await deleteAppFile(file.path, appFilesPassword);
                      if (
                        file.path === paths?.dbPath ||
                        file.name === "account.key" ||
                        file.name === "profiles.json"
                      ) {
                        window.location.reload();
                        return;
                      }
                      await load();
                    } catch (err) {
                      setError(errorMessage(err));
                    } finally {
                      setBusy(false);
                    }
                  })();
                }}
              >
                {t("settings.deleteAppFile")}
              </button>
            </li>
          ))}
        </ul>
      </SettingsFold>
      </div>

    </div>
  );
}

function MinifigsImportToggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  const { t } = useI18n();
  return (
    <label className="mt-3 flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        className="mt-1"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        {t("settings.krMinifigs")}
        <span className="app-muted mt-1 block">{t("settings.krMinifigsHint")}</span>
      </span>
    </label>
  );
}

function ExchangeSection({
  title,
  hint,
  mode,
  onModeChange,
  radioName,
  busy,
  onImport,
  onExport,
  importLabel,
  exportLabel,
  extra,
}: {
  title: string;
  hint: string;
  mode: ListMode;
  onModeChange: (value: ListMode) => void;
  radioName: string;
  busy: boolean;
  onImport: () => void;
  onExport: () => void;
  importLabel: string;
  exportLabel: string;
  extra?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <SettingsFold title={title}>
      <p className="app-muted text-sm">{hint}</p>
      <fieldset className="mt-3 flex flex-wrap gap-4 text-sm">
        <legend className="sr-only">
          {title} — {t("settings.skuTarget")}
        </legend>
        {(
          [
            ["stock", "listMode.stock"],
            ["wanted", "listMode.wanted"],
            ["both", "listMode.both"],
          ] as const
        ).map(([value, key]) => (
          <label key={value} className="inline-flex items-center gap-2">
            <input
              type="radio"
              name={radioName}
              checked={mode === value}
              onChange={() => onModeChange(value)}
            />
            {t(key)}
          </label>
        ))}
      </fieldset>
      {extra}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onImport}
          className="app-btn app-btn-primary"
        >
          {importLabel}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onExport}
          className="app-btn app-btn-secondary"
        >
          {exportLabel}
        </button>
      </div>
    </SettingsFold>
  );
}

function ProfilePasswordPanel({ onSwitchProfile }: { onSwitchProfile?: () => void }) {
  const { t } = useI18n();
  const [hasPassword, setHasPassword] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void activeProfile()
      .then((profile) => setHasPassword(Boolean(profile?.hasPassword)))
      .catch(() => setHasPassword(false));
  }, []);

  return (
    <div className="flex flex-col gap-2">
      {hasPassword ? (
        <p className="text-sm" style={{ color: "var(--ok)" }}>
          {t("profiles.passwordPresent")}
        </p>
      ) : (
        <>
          <p className="text-sm">{t("profiles.noPassword")}</p>
          <input
            className="app-input"
            type="password"
            autoComplete="off"
            placeholder={t("profiles.newPassword")}
            value={next}
            onChange={(event) => setNext(event.target.value)}
          />
        </>
      )}
      {hasPassword ? (
        <input
          className="app-input"
          type="password"
          autoComplete="off"
          placeholder={t("profiles.currentPassword")}
          value={current}
          onChange={(event) => setCurrent(event.target.value)}
        />
      ) : null}
      <div className="flex flex-wrap gap-2">
        {hasPassword ? null : (
          <button
            type="button"
            className="app-btn app-btn-secondary"
            onClick={() => {
              void setProfilePassword(next)
                .then(() => {
                  setHasPassword(true);
                  setNext("");
                  setCurrent("");
                  setError(null);
                  setNote(t("profiles.saved"));
                })
                .catch((err: unknown) => {
                  setNote(null);
                  setError(errorMessage(err));
                });
            }}
          >
            {t("profiles.setPassword")}
          </button>
        )}
        {hasPassword ? (
          <button
            type="button"
            className="app-btn app-btn-secondary"
            onClick={() => {
              void clearProfilePassword(current)
                .then(() => {
                  setHasPassword(false);
                  setCurrent("");
                  setError(null);
                  setNote(t("profiles.cleared"));
                })
                .catch((err: unknown) => {
                  setNote(null);
                  setError(errorMessage(err));
                });
            }}
          >
            {t("profiles.clearPassword")}
          </button>
        ) : null}
        {onSwitchProfile ? (
          <button type="button" className="app-btn app-btn-secondary" onClick={onSwitchProfile}>
            {t("profiles.switch")}
          </button>
        ) : null}
      </div>
      {note ? <p className="text-sm">{note}</p> : null}
      <StatusOk tone="error" text={error} onClose={() => setError(null)} />
    </div>
  );
}

function SettingsFold({
  title,
  children,
  danger,
  info,
  defaultOpen = true,
}: {
  title: ReactNode;
  children: ReactNode;
  danger?: boolean;
  info?: string;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className={`app-card overflow-hidden${danger ? " app-card-danger" : ""}`}
    >
      <summary
        className={`cursor-pointer px-4 py-3 text-base font-medium${danger ? " text-[var(--danger)]" : ""}`}
      >
        <span className="inline-flex items-center gap-2">
          {title}
          {info ? (
            <span
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
              }}
            >
              <InfoHover text={info} />
            </span>
          ) : null}
        </span>
      </summary>
      <div className="border-t border-[var(--border)] p-4">{children}</div>
    </details>
  );
}

function WarnIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
      <path d="m10.3 4.7-7.2 12.5A2 2 0 0 0 4.8 20h14.4a2 2 0 0 0 1.7-2.8L13.7 4.7a2 2 0 0 0-3.4 0Z" />
    </svg>
  );
}
