import { useEffect, useRef, useState, type FormEvent } from "react";
import { LOCALES, localeLabel, useI18n } from "../../i18n";
import { open } from "@tauri-apps/plugin-dialog";
import { errorMessage } from "../../lib/api";
import {
  applyDataPaths,
  applyDataRoot,
  BACKUP_KEEP_OPTIONS,
  createLocalBackup,
  fetchDataPaths,
  restoreDatabase,
  setBackupKeep,
  setCatalogImagesDir,
  type BackupKeep,
} from "../../lib/backupApi";
import { autoDataLayout } from "../../lib/dataRoot";
import { DataPathsMode, type PathsMode } from "../settings/DataPathsMode";
import { InfoHover } from "../../components/InfoHover";
import { StatusOk } from "../../components/StatusOk";
import { hasDisplayName, loadDisplayName, saveDisplayName } from "../../lib/displayName";
import { createLocation, listLocations } from "../../lib/locationsApi";
import { AccountsConnectSection } from "../settings/AccountsConnectSection";
import { setAccountingConfig } from "../../lib/accountingApi";
import { loadNavAutoClose, saveNavAutoClose } from "../../lib/navPrefs";
import { AddressFields } from "../../components/AddressFields";
import { loadLaunchFetch, saveLaunchFetch } from "../../lib/launchFetchPrefs";
import {
  EMPTY_SELLER,
  FX_INTERVALS,
  getResetHintQuestion,
  hasResetPassword,
  saveResetHint,
  setResetPassword,
  setSellerProfile,
  type FxIntervalMin,
  type SellerProfile,
} from "../../lib/settingsApi";
import {
  loadSkuLinkTarget,
  saveSkuLinkTarget,
  type SkuLinkTarget,
} from "../../lib/skuLinks";
import { useMoney } from "../../lib/CurrencyProvider";
import { CURRENCIES, currencySuffix, type Currency } from "../../lib/money";
import { locationLabel } from "../../lib/locationLabel";
import { isStarWarsUnlocked, type ThemePreference } from "../../lib/theme";
import { SetupCornerTools } from "../../components/SidebarFooter";
import { BusyOverlay } from "../../components/BusyOverlay";
import { applyUiSettings } from "../../lib/uiBackup";
import {
  activeProfile,
  notifyProfileChanged,
  renameProfile,
  setProfileAvatar,
  setProfileAvatarFile,
  setProfilePassword,
} from "../../lib/profilesApi";
import { AVATAR_PRESETS, ProfileAvatar } from "../profiles/ProfileAvatar";
import {
  applyUiScale,
  loadUiScale,
  saveUiScale,
  UI_SCALES,
  type UiScale,
} from "../../lib/uiScale";

type Props = {
  themePref: ThemePreference;
  onThemeChange: (value: ThemePreference) => void;
  onCreated: () => void;
};

type StepId =
  | "who"
  | "seller"
  | "paths"
  | "wh"
  | "theme"
  | "sku"
  | "pw"
  | "origin"
  | "acc"
  | "accountsAsk"
  | "accounts"
  | "sum";


function parentDir(filePath: string): string {
  const i = Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\"));
  return i > 0 ? filePath.slice(0, i) : filePath;
}

function joinDbFile(dir: string): string {
  if (/\.sqlite$/i.test(dir)) return dir;
  const sep = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
  return `${dir.replace(/[\\/]$/, "")}${sep}warehouse.sqlite`;
}

export function FirstWarehouseGate({ themePref, onThemeChange, onCreated }: Props) {
  const { t, locale, setLocale } = useI18n();
  const {
    bookCurrency,
    setBookCurrency,
    displayCurrency,
    setDisplayCurrency,
    fxEnabled,
    setFxEnabled,
    fxIntervalMin,
    setFxIntervalMin,
  } = useMoney();
  const [startMode, setStartMode] = useState<"ask" | "scratch" | "restore">("ask");
  const [step, setStep] = useState(0);
  const [nick, setNick] = useState(() => (hasDisplayName() ? loadDisplayName() : ""));
  const [seller, setSeller] = useState<SellerProfile>(EMPTY_SELLER);
  const [launchFetch, setLaunchFetch] = useState(() => loadLaunchFetch());
  const [backupKeep, setBackupKeepState] = useState<BackupKeep>(5);
  const [dbDir, setDbDir] = useState("");
  const [secretsDir, setSecretsDir] = useState("");
  const [backupsDir, setBackupsDir] = useState("");
  const [catalogImagesDir, setCatalogImagesDirState] = useState("");
  const [pathsMode, setPathsMode] = useState<PathsMode>("auto");
  const [dataRoot, setDataRoot] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [secondCode, setSecondCode] = useState("");
  const [secondWarehouse, setSecondWarehouse] = useState("");
  const [promoAsk, setPromoAsk] = useState<boolean | null>(null);
  const [promoCode, setPromoCode] = useState("");
  const [promoName, setPromoName] = useState("");
  const [usePassword, setUsePassword] = useState(false);
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [useLogin, setUseLogin] = useState(false);
  const [loginPassword, setLoginPassword] = useState("");
  const [restorePassword, setRestorePassword] = useState("");
  const [loginConfirm, setLoginConfirm] = useState("");
  const [hintQuestion, setHintQuestion] = useState("");
  const [hintAnswer, setHintAnswer] = useState("");
  const [skuLink, setSkuLink] = useState<SkuLinkTarget>(() => loadSkuLinkTarget());
  const [autoBackupNote, setAutoBackupNote] = useState(true);
  const [navAutoClose, setNavAutoClose] = useState(() => loadNavAutoClose());
  const [uiScale, setUiScale] = useState<UiScale>(() => loadUiScale());
  const [originPl, setOriginPl] = useState<boolean | null>(null);
  const [accountsNow, setAccountsNow] = useState<boolean | null>(null);
  const [accEnable, setAccEnable] = useState(true);
  const [taxYear, setTaxYear] = useState(String(new Date().getFullYear()));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [passwordSet, setPasswordSet] = useState(false);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [profileName, setProfileName] = useState("");
  const [avatar, setAvatar] = useState<string | null>(null);
  const warehouseCreated = useRef(false);
  useEffect(() => {
    if (themePref === "starwars" && !isStarWarsUnlocked()) onThemeChange("auto");
  }, [themePref, onThemeChange]);
  const flow: StepId[] = [
    "who",
    "pw",
    "seller",
    "paths",
    "wh",
    "theme",
    "sku",
    "origin",
    ...(originPl === true ? (["acc"] as const) : []),
    "accountsAsk",
    ...(accountsNow === true ? (["accounts"] as const) : []),
    "sum",
  ];
  const stepId = flow[step] ?? "who";
  const STEPS = flow.length;

  useEffect(() => {
    Promise.all([hasResetPassword(), getResetHintQuestion()])
      .then(([hasPassword, hint]) => setPasswordSet(hasPassword || Boolean(hint)))
      .catch(() => setPasswordSet(false));
    activeProfile()
      .then((profile) => {
        setProfileId(profile?.id ?? null);
        setProfileName(profile?.name ?? "");
        setAvatar(profile?.avatar ?? null);
        const name = profile?.name?.trim() ?? "";
        if (name && name !== "Domyślny") {
          setNick(name);
          saveDisplayName(name);
        }
      })
      .catch(() => {
        setProfileId(null);
      });
    fetchDataPaths()
      .then((paths) => {
        setDbDir((current) => current || parentDir(paths.dbPath));
        setSecretsDir((current) => current || paths.secretsDir);
        setBackupsDir((current) => current || paths.backupsDir);
        setCatalogImagesDirState((current) => current || paths.catalogImagesDir);
      })
      .catch(() => {});
  }, []);

  function passwordError(): string | null {
    if (passwordSet) return null;
    if (useLogin) {
      if (loginPassword.trim().length < 8) return t("setup.loginMin");
      if (loginPassword !== loginConfirm) return t("setup.passwordMismatch");
    }
    if (usePassword) {
      if (password.trim().length < 8) return t("setup.passwordMin");
      if (password !== passwordConfirm) return t("setup.passwordMismatch");
    }
    if (hintQuestion.trim().length < 3 || hintAnswer.trim().length < 3) {
      return t("setup.hintRequired");
    }
    return null;
  }

  async function pickFolder(current: string, setter: (value: string) => void) {
    try {
      const dir = await open({
        directory: true,
        multiple: false,
        defaultPath: current.trim() || undefined,
      });
      if (typeof dir === "string" && dir) setter(dir);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  function goNext() {
    if (stepId === "who" && !nick.trim()) {
      setError(t("setup.nickRequired"));
      return;
    }
    if (stepId === "paths" && pathsMode === "auto" && !dataRoot.trim()) {
      setError(t("setup.pathsRootRequired"));
      return;
    }
    if (stepId === "paths" && pathsMode === "manual" && (!dbDir.trim() || !secretsDir.trim() || !backupsDir.trim())) {
      setError(t("setup.pathsHint"));
      return;
    }
    if (stepId === "wh" && !code.trim()) {
      setError(t("setup.numberRequired"));
      return;
    }
    if (stepId === "wh" && !name.trim()) {
      setError(t("setup.nameRequired"));
      return;
    }
    if (stepId === "wh" && (secondCode.trim() || secondWarehouse.trim()) && (!secondCode.trim() || !secondWarehouse.trim())) {
      setError(t("setup.numberRequired"));
      return;
    }
    if (stepId === "wh" && promoAsk === true && !promoCode.trim()) {
      setError(t("setup.numberRequired"));
      return;
    }
    if (stepId === "wh" && promoAsk === null) {
      setError(t("setup.accountsRequired"));
      return;
    }
    if (stepId === "pw") {
      const err = passwordError();
      if (err) {
        setError(err);
        return;
      }
    }
    if (stepId === "origin" && originPl === null) {
      setError(t("setup.originRequired"));
      return;
    }
    if (stepId === "accountsAsk" && accountsNow === null) {
      setError(t("setup.accountsRequired"));
      return;
    }
    setError(null);
    setStep((s) => Math.min(s + 1, STEPS - 1));
  }

  async function finish(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    const mainCode = code.trim();
    if (!nick.trim()) {
      setError(t("setup.nickRequired"));
      setStep(Math.max(0, flow.indexOf("who")));
      return;
    }
    if (pathsMode === "auto" && !dataRoot.trim()) {
      setError(t("setup.pathsRootRequired"));
      setStep(Math.max(0, flow.indexOf("paths")));
      return;
    }
    if (!mainCode) {
      setError(t("setup.numberRequired"));
      setStep(Math.max(0, flow.indexOf("wh")));
      return;
    }
    if (!trimmed) {
      setError(t("setup.nameRequired"));
      setStep(Math.max(0, flow.indexOf("wh")));
      return;
    }
    if (promoAsk === null) {
      setError(t("setup.accountsRequired"));
      setStep(Math.max(0, flow.indexOf("wh")));
      return;
    }
    const already = (await hasResetPassword()) || Boolean(await getResetHintQuestion());
    const err = already ? null : passwordError();
    if (err) {
      setError(err);
      setStep(Math.max(0, flow.indexOf("pw")));
      return;
    }

    setSaving(true);
    try {
      saveDisplayName(nick);
      const profile = await activeProfile();
      const nextProfileName = nick.trim().slice(0, 40);
      if (profile && nextProfileName && nextProfileName !== profile.name) {
        await renameProfile(profile.id, nextProfileName);
        notifyProfileChanged();
      }
      saveSkuLinkTarget(skuLink);
      saveNavAutoClose(navAutoClose);
      saveLaunchFetch(launchFetch);
      await setBackupKeep(backupKeep);
      setBookCurrency(bookCurrency);
      if (!fxEnabled) setDisplayCurrency(bookCurrency);
      await setSellerProfile(seller);
      await setAccountingConfig({
        originPl: originPl === true,
        accountingEnabled: originPl === true && accEnable,
        taxYear: Number(taxYear) || new Date().getFullYear(),
      });
      if (!already) {
        await saveResetHint(null, hintQuestion, hintAnswer);
        if (useLogin) await setProfilePassword(loginPassword);
        if (usePassword) await setResetPassword(password, null, null);
      }
      if (!warehouseCreated.current) {
        const used = new Set([trimmed.toLowerCase()]);
        await createLocation({
          code: mainCode,
          name: trimmed,
          parentId: null,
          notes: null,
          kind: "STOCK",
        });
        const second = secondWarehouse.trim();
        const secondNo = secondCode.trim();
        if (second && secondNo && !used.has(second.toLowerCase())) {
          used.add(second.toLowerCase());
          await createLocation({
            code: secondNo,
            name: second,
            parentId: null,
            notes: null,
            kind: "STOCK",
          });
        }
        if (promoAsk === true) {
          const promo = promoName.trim() || t("locations.promo");
          const promoNo = promoCode.trim();
          if (promoNo && !used.has(promo.toLowerCase())) {
            await createLocation({
              code: promoNo,
              name: promo,
              parentId: null,
              notes: null,
              kind: "PROMO",
            });
          }
        }
        warehouseCreated.current = true;
      }
      let applied;
      if (pathsMode === "auto") {
        applied = await applyDataRoot(dataRoot.trim());
      } else {
        if (catalogImagesDir.trim()) {
          await setCatalogImagesDir(catalogImagesDir.trim());
        }
        applied = await applyDataPaths({
          dbPath: joinDbFile(dbDir.trim()),
          secretsDir: secretsDir.trim(),
          backupsDir: backupsDir.trim(),
        });
      }
      if (autoBackupNote && !applied.needsRelaunch) {
        try {
          await createLocalBackup();
        } catch (err) {
          setError(t("setup.backupFailed", { error: errorMessage(err) }));
          return;
        }
      }
      setError(null);
      if (applied.needsRelaunch) {
        window.location.reload();
        return;
      }
      onCreated();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function restoreFromZip() {
    const path = await open({
      title: t("settings.restoreTitle"),
      multiple: false,
      filters: [{ name: "ZIP", extensions: ["zip"] }],
    });
    if (!path || Array.isArray(path)) return;
    if (restorePassword.trim().length < 8) {
      setError(t("settings.profilePasswordNeeded"));
      return;
    }
    setSaving(true);
    try {
      const ui = await restoreDatabase(path, restorePassword);
      applyUiSettings(ui);
      const locations = await listLocations();
      if (locations.length > 0) {
        window.location.reload();
        return;
      }
      setError(t("setup.restoreHint"));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (startMode !== "scratch") {
    return (
      <div className="app-shell app-setup-gate">
        {saving ? <BusyOverlay blocking={false} title={t("setup.restoreGo")} /> : null}
        <div className="app-card app-setup-card p-6">
          <img
            src="/app-icon.png"
            alt=""
            className="app-brand-icon mb-3"
            width={56}
            height={56}
            decoding="async"
          />
          <p className="text-xs font-semibold tracking-wide text-[var(--accent)] uppercase">
            {t("setup.firstRun")}
          </p>
          <h1 className="mt-2 text-xl font-semibold tracking-tight">{t("app.name")}</h1>
          <p className="app-muted mt-2 text-sm">{t("setup.startAsk")}</p>
          <StatusOk className="mt-3" tone="error" text={error} onClose={() => setError(null)} />
          {startMode === "ask" ? (
            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                className="app-btn app-btn-primary"
                onClick={() => setStartMode("scratch")}
              >
                {t("setup.startFresh")}
              </button>
              <button
                type="button"
                className="app-btn app-btn-secondary"
                onClick={() => setStartMode("restore")}
              >
                {t("setup.startRestore")}
              </button>
            </div>
          ) : (
            <div className="mt-5 flex flex-col gap-3">
              <p className="app-muted text-sm">{t("setup.restoreHint")}</p>
              <label className="flex max-w-md flex-col gap-1">
                <span className="inline-flex items-center gap-2 app-muted">
                  {t("profiles.passwordTitle")}
                  <InfoHover text={t("setup.restorePasswordHint")} />
                </span>
                <input
                  className="app-input"
                  type="password"
                  value={restorePassword}
                  onChange={(event) => setRestorePassword(event.target.value)}
                />
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="app-btn app-btn-primary w-fit"
                  disabled={saving}
                  onClick={() => void restoreFromZip()}
                >
                  {t("setup.restoreGo")}
                </button>
                <InfoHover text={t("setup.restoreFileHint")} />
              </div>
              <button
                type="button"
                className="app-btn app-btn-secondary w-fit"
                onClick={() => setStartMode("ask")}
              >
                {t("common.back")}
              </button>
            </div>
          )}
        </div>
        <SetupCornerTools themePref={themePref} onThemeChange={onThemeChange} />
      </div>
    );
  }

  return (
    <div className="app-shell app-setup-gate">
      <form
        onSubmit={(event) => {
          if (step < STEPS - 1) {
            event.preventDefault();
            goNext();
            return;
          }
          void finish(event);
        }}
        className={`app-card app-setup-card p-6 ${stepId === "accounts" ? "is-accounts" : ""}`}
      >
        <div className="app-setup-body">
        <img
          src="/app-icon.png"
          alt=""
          className="app-brand-icon mb-3"
          width={56}
          height={56}
          decoding="async"
        />
        <p className="text-xs font-semibold tracking-wide text-[var(--accent)] uppercase">
          {t("setup.firstRun")}
        </p>
        <h1 className="mt-2 text-xl font-semibold tracking-tight">{t("app.name")}</h1>
        <p className="app-muted mt-1 text-sm">{t("setup.config")}</p>
        <p className="app-muted mt-2 text-sm">
          {t("setup.step", { current: step + 1, total: STEPS })}
        </p>

        <ol className="mt-4 flex gap-2" aria-label={t("setup.config")}>
          {Array.from({ length: STEPS }, (_, i) => (
            <li
              key={i}
              className="h-1.5 flex-1 rounded-full"
              style={{
                background:
                  i <= step
                    ? "var(--accent)"
                    : "color-mix(in srgb, var(--text-secondary) 25%, transparent)",
              }}
            />
          ))}
        </ol>

        <div className="app-setup-scroll">
        <StatusOk tone="error" text={error} onClose={() => setError(null)} />

        {stepId === "who" ? (
          <div className="mt-4 flex flex-col gap-3 text-sm">
            <label className="flex flex-col gap-1">
              <span className="app-muted">{t("setup.nick")}</span>
              <input
                className="app-input"
                value={nick}
                maxLength={40}
                onChange={(e) => setNick(e.target.value.slice(0, 40))}
                autoFocus
                required
              />
            </label>
          </div>
        ) : null}

        {stepId === "seller" ? (
          <div className="mt-4 flex flex-col gap-3 text-sm">
            <p className="font-medium">{t("settings.seller")}</p>
            <p className="app-muted">{t("settings.sellerHint")}</p>
            {(
              [
                ["name", t("settings.sellerName")],
                ["nip", t("field.nip")],
                ["phone", t("field.phone")],
                ["email", t("field.email")],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex flex-col gap-1">
                <span className="app-muted">{label}</span>
                <input
                  className="app-input"
                  value={seller[key]}
                  onChange={(e) => setSeller((current) => ({ ...current, [key]: e.target.value }))}
                  autoFocus={key === "name"}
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
              onChange={(next) => setSeller((current) => ({ ...current, ...next }))}
            />
          </div>
        ) : null}

        {stepId === "paths" ? (
          <div className="mt-4 flex flex-col gap-3 text-sm">
            <p className="font-medium">{t("setup.paths")}</p>
            <DataPathsMode
              mode={pathsMode}
              onMode={setPathsMode}
              root={dataRoot}
              onPickRoot={() =>
                void pickFolder(dataRoot, (value) => {
                  setDataRoot(value);
                  const layout = autoDataLayout(value);
                  setDbDir(layout.dbDir);
                  setSecretsDir(layout.secretsDir);
                  setBackupsDir(layout.backupsDir);
                  setCatalogImagesDirState(layout.catalogImagesDir);
                })
              }
            />
            {pathsMode === "manual" ? (
            <div className="flex flex-col gap-3">
              {(
                [
                  [t("setup.dbFile"), dbDir ? joinDbFile(dbDir) : "…", () => void pickFolder(dbDir, setDbDir)],
                  [t("setup.secretsDir"), secretsDir || "…", () => void pickFolder(secretsDir, setSecretsDir)],
                  [t("setup.backupsDir"), backupsDir || "…", () => void pickFolder(backupsDir, setBackupsDir)],
                  [
                    t("settings.catalogImagesDir"),
                    catalogImagesDir || "…",
                    () => void pickFolder(catalogImagesDir, setCatalogImagesDirState),
                  ],
                ] as const
              ).map(([title, value, onPick]) => (
                <div key={title} className="app-path-row">
                  <span className="app-muted">{title}</span>
                  <span className="app-path-value">{value}</span>
                  <button type="button" className="app-btn app-btn-secondary w-fit" onClick={onPick}>
                    {t("setup.pickFolder")}
                  </button>
                </div>
              ))}
            </div>
            ) : null}
            <label className="flex max-w-md flex-col gap-1">
              <span className="inline-flex items-center gap-2 app-muted">
                {t("profiles.passwordTitle")}
                <InfoHover text={t("setup.restorePasswordHint")} />
              </span>
              <input
                className="app-input"
                type="password"
                value={restorePassword}
                onChange={(event) => setRestorePassword(event.target.value)}
              />
            </label>
            <div className="flex items-center gap-2">
            <button
              type="button"
              className="app-btn app-btn-secondary w-fit"
              disabled={saving}
              onClick={() => {
                void (async () => {
                  const path = await open({
                    title: t("settings.restoreTitle"),
                    multiple: false,
                    filters: [{ name: "ZIP", extensions: ["zip"] }],
                  });
                  if (!path || Array.isArray(path)) return;
                  if (restorePassword.trim().length < 8) {
                    setError(t("settings.profilePasswordNeeded"));
                    return;
                  }
                  setSaving(true);
                  try {
                    const ui = await restoreDatabase(path, restorePassword);
                    applyUiSettings(ui);
                    const locations = await listLocations();
                    if (locations.length > 0) {
                      window.location.reload();
                      return;
                    }
                    setError(null);
                  } catch (err) {
                    setError(errorMessage(err));
                  } finally {
                    setSaving(false);
                  }
                })();
              }}
            >
              {t("setup.restoreDb")}
            </button>
            <InfoHover text={t("setup.restoreFileHint")} />
            </div>
          </div>
        ) : null}

        {stepId === "wh" ? (
          <div className="mt-4 flex flex-col gap-3 text-sm">
            <label className="flex flex-col gap-1">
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
            <label className="flex flex-col gap-1">
              <span className="app-muted">{t("setup.warehouseNumber")}</span>
              <input
                className="app-input"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoFocus
                required
                placeholder={t("setup.warehouseNumberPlaceholder")}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="app-muted">{t("setup.mainWarehouse")}</span>
              <input
                className="app-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder={t("setup.warehousePlaceholder")}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="app-muted">{t("field.warehouseNumber")}</span>
              <input
                className="app-input"
                value={secondCode}
                onChange={(e) => setSecondCode(e.target.value)}
                placeholder={t("setup.warehouseNumberPlaceholder")}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="app-muted">{t("setup.secondWarehouse")}</span>
              <input
                className="app-input"
                value={secondWarehouse}
                onChange={(e) => setSecondWarehouse(e.target.value)}
              />
            </label>
            <p className="font-medium">{t("setup.promoWarehouse")}</p>
            <p className="app-muted">{t("setup.promoWarehouseHint")}</p>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="promo-ask"
                checked={promoAsk === true}
                onChange={() => setPromoAsk(true)}
              />
              {t("common.yes")}
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="promo-ask"
                checked={promoAsk === false}
                onChange={() => setPromoAsk(false)}
              />
              {t("common.no")}
            </label>
            {promoAsk === true ? (
              <>
                <label className="flex flex-col gap-1">
                  <span className="app-muted">{t("field.warehouseNumber")}</span>
                  <input
                    className="app-input"
                    value={promoCode}
                    onChange={(e) => setPromoCode(e.target.value)}
                    placeholder={t("setup.warehouseNumberPlaceholder")}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="app-muted">{t("setup.promoWarehouseName")}</span>
                  <input
                    className="app-input"
                    value={promoName}
                    onChange={(e) => setPromoName(e.target.value)}
                    placeholder={t("setup.promoWarehousePlaceholder")}
                  />
                </label>
              </>
            ) : null}
          </div>
        ) : null}

        {stepId === "theme" ? (
          <div className="mt-4 flex flex-col gap-3 text-sm">
            <p className="font-medium">{t("settings.launchFetch")}</p>
            <p className="app-muted">{t("settings.launchFetchHint")}</p>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={launchFetch.prices}
                onChange={(e) => setLaunchFetch((current) => ({ ...current, prices: e.target.checked }))}
              />
              {t("settings.launchFetchPrices")}
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={launchFetch.photos}
                onChange={(e) => setLaunchFetch((current) => ({ ...current, photos: e.target.checked }))}
              />
              {t("settings.launchFetchPhotos")}
            </label>
            <p className="font-medium">{t("settings.backupKeep")}</p>
            <p className="app-muted">{t("settings.backupKeepHint")}</p>
            <select
              className="app-input"
              value={backupKeep}
              onChange={(e) => setBackupKeepState(Number(e.target.value) as BackupKeep)}
            >
              {BACKUP_KEEP_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {t(`settings.backupKeep.${n}` as "settings.backupKeep.0")}
                </option>
              ))}
            </select>
            <label className="flex flex-col gap-1">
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
            <label className="flex flex-col gap-1">
              <span className="app-muted">{t("settings.currency")}</span>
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
            <p className="app-muted">{t("setup.currencyHint")}</p>
            <label className="flex items-start gap-2">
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
                <label className="flex flex-col gap-1">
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
                <label className="flex flex-col gap-1">
                  <span className="app-muted">{t("settings.fxInterval")}</span>
                  <select
                    className="app-input"
                    value={fxIntervalMin}
                    onChange={(e) =>
                      setFxIntervalMin(Number(e.target.value) as FxIntervalMin)
                    }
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
            <label className="flex items-start gap-2">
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
          </div>
        ) : null}

        {stepId === "sku" ? (
          <div className="mt-4 flex flex-col gap-3 text-sm">
            <label className="flex flex-col gap-1">
              <span className="app-muted">{t("setup.skuLinkHint")}</span>
              <select
                className="app-input"
                value={skuLink}
                onChange={(e) => setSkuLink(e.target.value as SkuLinkTarget)}
                autoFocus
              >
                <option value="bricklink">BrickLink</option>
                <option value="rebrickable">Rebrickable</option>
                <option value="brickowl">BrickOwl</option>
                <option value="ask">{t("settings.skuOpensAsk")}</option>
              </select>
            </label>
          </div>
        ) : null}

        {stepId === "pw" ? (
          <div className="mt-4 flex flex-col gap-3 text-sm">
            <p className="app-muted">
              {passwordSet ? t("setup.passwordKept") : t("setup.passwordHint")}
            </p>
            {profileId ? (
              <div className="flex flex-col gap-2">
                <p className="font-medium">{t("profiles.avatar")}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <ProfileAvatar avatar={avatar} name={profileName || nick} />
                  {AVATAR_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className="rounded-full"
                      onClick={() => {
                        void setProfileAvatar(profileId, preset)
                          .then((profile) => setAvatar(profile.avatar ?? preset))
                          .catch((err: unknown) => setError(errorMessage(err)));
                      }}
                    >
                      <ProfileAvatar avatar={preset} name={profileName || nick} size={40} />
                    </button>
                  ))}
                  <button
                    type="button"
                    className="app-btn app-btn-secondary"
                    onClick={() => {
                      void (async () => {
                        const path = await open({
                          multiple: false,
                          filters: [{ name: "Image", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }],
                        });
                        if (!path || Array.isArray(path)) return;
                        try {
                          const profile = await setProfileAvatarFile(profileId, path);
                          setAvatar(profile.avatar ?? null);
                        } catch (err) {
                          setError(errorMessage(err));
                        }
                      })();
                    }}
                  >
                    {t("profiles.avatarFile")}
                  </button>
                </div>
                <p className="app-muted text-xs">{t("profiles.avatarHint")}</p>
              </div>
            ) : null}
            {passwordSet ? null : (
            <>
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={useLogin}
                onChange={(e) => setUseLogin(e.target.checked)}
              />
              <span>{t("setup.loginUse")}</span>
            </label>
            {useLogin ? (
              <>
                <label className="flex flex-col gap-1">
                  <span className="app-muted">{t("setup.loginPassword")}</span>
                  <input
                    type="password"
                    className="app-input"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    autoComplete="off"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="app-muted">{t("setup.passwordConfirm")}</span>
                  <input
                    type="password"
                    className="app-input"
                    value={loginConfirm}
                    onChange={(e) => setLoginConfirm(e.target.value)}
                    autoComplete="off"
                  />
                </label>
              </>
            ) : null}
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={usePassword}
                onChange={(e) => setUsePassword(e.target.checked)}
              />
              <span>{t("setup.passwordUse", { nick: nick.trim() || "…" })}</span>
            </label>
            {usePassword ? (
            <>
            <label className="flex flex-col gap-1">
              <span className="app-muted">{t("setup.resetPassword")}</span>
              <input
                type="password"
                className="app-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoFocus
                minLength={4}
                required
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="app-muted">{t("setup.passwordConfirm")}</span>
              <input
                type="password"
                className="app-input"
                value={passwordConfirm}
                onChange={(e) => setPasswordConfirm(e.target.value)}
                minLength={4}
                required
              />
            </label>
            </>
            ) : null}
            <p className="app-muted">{t("setup.hintHint")}</p>
            <label className="flex flex-col gap-1">
              <span className="app-muted">{t("setup.hintQuestion")}</span>
              <input
                className="app-input"
                value={hintQuestion}
                onChange={(e) => setHintQuestion(e.target.value)}
                required
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="app-muted">{t("setup.hintAnswer")}</span>
              <input
                type="password"
                className="app-input"
                value={hintAnswer}
                onChange={(e) => setHintAnswer(e.target.value)}
                autoComplete="off"
                required
              />
            </label>
            </>
            )}
          </div>
        ) : null}

        {stepId === "origin" ? (
          <div className="mt-4 flex flex-col gap-3 text-sm">
            <p className="font-medium">{t("setup.originPl")}</p>
            <p className="app-muted">{t("setup.originHint")}</p>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="origin-pl"
                checked={originPl === true}
                onChange={() => setOriginPl(true)}
              />
              {t("setup.originYes")}
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="origin-pl"
                checked={originPl === false}
                onChange={() => setOriginPl(false)}
              />
              {t("setup.originNo")}
            </label>
          </div>
        ) : null}

        {stepId === "acc" ? (
          <div className="mt-4 flex flex-col gap-3 text-sm">
            <p className="font-medium">{t("setup.accounting")}</p>
            <p className="app-muted">{t("setup.accountingHint")}</p>
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={accEnable}
                onChange={(e) => setAccEnable(e.target.checked)}
              />
              {t("setup.accountingEnable")}
            </label>
            <label className="flex flex-col gap-1">
              <span className="app-muted">{t("acc.year")}</span>
              <input
                className="app-input"
                type="number"
                value={taxYear}
                onChange={(e) => setTaxYear(e.target.value)}
              />
            </label>
          </div>
        ) : null}

        {stepId === "accountsAsk" ? (
          <div className="mt-4 flex flex-col gap-3 text-sm">
            <p className="font-medium">{t("setup.accountsNow")}</p>
            <p className="app-muted">{t("setup.accountsNowHint")}</p>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="accounts-now"
                checked={accountsNow === true}
                onChange={() => setAccountsNow(true)}
              />
              {t("setup.originYes")}
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="accounts-now"
                checked={accountsNow === false}
                onChange={() => setAccountsNow(false)}
              />
              {t("setup.originNo")}
            </label>
          </div>
        ) : null}

        {stepId === "accounts" ? (
          <div className="mt-4">
            <p className="font-medium text-sm">{t("settings.accounts")}</p>
            <AccountsConnectSection compact />
          </div>
        ) : null}

        {stepId === "sum" ? (
          <div className="mt-4 space-y-3 text-sm">
            <p className="font-medium">{t("setup.summary")}</p>
            <ul className="app-muted list-disc space-y-1 pl-5">
              {seller.name.trim() ? (
                <li>
                  {t("settings.seller")}:{" "}
                  <strong className="text-[var(--text)]">{seller.name.trim()}</strong>
                </li>
              ) : null}
              <li>
                {t("setup.summaryWarehouse", {
                  name: locationLabel({ code, name: name.trim() || "—" }),
                })}
                {secondWarehouse.trim()
                  ? ` · ${t("setup.summarySecond", {
                      name: locationLabel({ code: secondCode, name: secondWarehouse.trim() }),
                    })}`
                  : ""}
                {promoAsk === true
                  ? ` · ${t("setup.summaryPromo", {
                      name: locationLabel({
                        code: promoCode,
                        name: promoName.trim() || t("locations.promo"),
                      }),
                    })}`
                  : ""}
              </li>
              <li>
                {t("app.theme")}:{" "}
                <strong className="text-[var(--text)]">
                  {themePref === "auto"
                    ? t("app.theme.auto")
                    : themePref === "light"
                      ? t("app.theme.light")
                      : themePref === "xmas"
                        ? t("app.theme.xmas")
                        : themePref === "halloween"
                          ? t("app.theme.halloween")
                          : themePref === "starwars"
                            ? t("app.theme.starwars")
                            : t("app.theme.dark")}
                </strong>
              </li>
              <li>
                {t("app.scale")}:{" "}
                <strong className="text-[var(--text)]">
                  {uiScale === "auto" ? t("app.scale.auto") : `${uiScale}%`}
                </strong>
              </li>
              <li>
                {t("app.language")}:{" "}
                <strong className="text-[var(--text)]">{localeLabel(locale)}</strong>
              </li>
              <li>
                {t("settings.currency")}:{" "}
                <strong className="text-[var(--text)]">
                  {bookCurrency} ({currencySuffix(bookCurrency)})
                </strong>
              </li>
            </ul>
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={autoBackupNote}
                onChange={(e) => setAutoBackupNote(e.target.checked)}
              />
              <span className="app-muted">{t("setup.autoBackup")}</span>
            </label>
          </div>
        ) : null}

        </div>
        </div>
        <div className="mt-5 flex shrink-0 gap-2">
          {step > 0 ? (
            <button
              type="button"
              className="app-btn app-btn-secondary flex-1"
              disabled={saving}
              onClick={() => {
                setError(null);
                setStep((s) => s - 1);
              }}
            >
              {t("common.back")}
            </button>
          ) : null}
          {step < STEPS - 1 ? (
            <button
              type="button"
              className="app-btn app-btn-primary flex-1"
              disabled={saving}
              onClick={goNext}
            >
              {t("common.next")}
            </button>
          ) : (
            <button
              type="submit"
              disabled={saving}
              className="app-btn app-btn-primary flex-1"
            >
              {saving ? t("common.loading") : t("common.finish")}
            </button>
          )}
        </div>
      </form>
      <SetupCornerTools themePref={themePref} onThemeChange={onThemeChange} />
    </div>
  );
}
