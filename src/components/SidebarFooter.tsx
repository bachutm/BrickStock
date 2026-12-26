import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { DownloadCenter } from "./DownloadCenter";
import { AboutDialog } from "../features/about/AboutDialog";
import { PhoneDialog } from "../features/phone/PhoneDialog";
import { phoneBridgeStatus } from "../lib/phoneApi";
import { notifyDataChanged } from "../lib/dataEvents";
import { WarehouseDialog } from "../features/warehouse/WarehouseDialog";
import { LOCALES, localeLabel, useI18n } from "../i18n";
import { APP_RELEASE_DATE, APP_VERSION } from "../lib/appMeta";
import {
  applyWindowMode,
  loadWindowMode,
  nextWindowMode,
  saveWindowMode,
  type WindowMode,
} from "../lib/windowMode";
import { formatDate } from "../lib/date";
import {
  isStarWarsUnlocked,
  lockStarWars,
  unlockStarWars,
  type ThemePreference,
} from "../lib/theme";
import { UI_SCALES, type UiScale } from "../lib/uiScale";

type MenuId = "lang" | "theme" | "scale" | "keys" | null;

type Props = {
  themePref: ThemePreference;
  onThemeChange: (value: ThemePreference) => void;
  uiScale: UiScale;
  onUiScaleChange: (value: UiScale) => void;
  profileActive: boolean;
  onProfile: () => void;
};

export function SidebarFooter({
  themePref,
  onThemeChange,
  uiScale,
  onUiScaleChange,
  profileActive,
  onProfile,
}: Props) {
  const { t, locale, setLocale } = useI18n();
  const [open, setOpen] = useState<MenuId>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [airOn, setAirOn] = useState(false);
  useEffect(() => {
    void phoneBridgeStatus()
      .then((row) => setAirOn(row.running))
      .catch(() => setAirOn(false));
  }, []);
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let dead = false;
    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen("phone-bridge", () => {
        notifyDataChanged();
      }).then((fn) => {
        if (dead) fn();
        else unlisten = fn;
      }),
    );
    return () => {
      dead = true;
      unlisten?.();
    };
  }, []);
  const [windowMode, setWindowMode] = useState<WindowMode>(() => loadWindowMode());
  const [warehouseOpen, setWarehouseOpen] = useState(false);
  const [starwars, setStarwars] = useState(() => isStarWarsUnlocked());
  useEffect(() => {
    function onWars() {
      setStarwars(isStarWarsUnlocked());
    }
    window.addEventListener("lego-warehouse-starwars", onWars);
    return () => window.removeEventListener("lego-warehouse-starwars", onWars);
  }, []);
  const eggClicks = useRef(0);
  const eggTimer = useRef<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  function onVersionClick() {
    eggClicks.current += 1;
    if (eggTimer.current != null) window.clearTimeout(eggTimer.current);
    eggTimer.current = window.setTimeout(() => {
      eggClicks.current = 0;
    }, 1600);
    if (eggClicks.current >= 6) {
      eggClicks.current = 0;
      if (unlockStarWars()) setStarwars(true);
      setWarehouseOpen(true);
    }
  }

  useEffect(() => {
    if (!open) return;
    function onDoc(event: MouseEvent) {
      const target = event.target as Node;
      if (rootRef.current?.contains(target)) return;
      if ((target as HTMLElement).closest?.(".app-popover")) return;
      setOpen(null);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(null);
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="sidebar-footer">
      <button
        type="button"
        className="app-nav-btn"
        aria-current={profileActive ? "page" : undefined}
        onClick={() => {
          setOpen(null);
          onProfile();
        }}
      >
        <span className="sidebar-footer-profile">
          <IconUser />
          {t("nav.profile")}
        </span>
      </button>
      <div className="sidebar-footer-tools">
        <button
          type="button"
          className="app-icon-btn"
          aria-label={t("downloads.title")}
          title={t("downloads.title")}
          onClick={() => {
            setOpen(null);
            setDownloadsOpen(true);
          }}
        >
          <IconDownload />
        </button>
        <IconMenu
          open={open === "lang"}
          label={`${t("app.language")}: ${localeLabel(locale)}`}
          onToggle={() => setOpen((v) => (v === "lang" ? null : "lang"))}
          icon={<span className="sidebar-lang-code">{locale.toUpperCase()}</span>}
        >
          {LOCALES.map((code) => (
            <MenuItem
              key={code}
              selected={locale === code}
              onPick={() => {
                setLocale(code);
                setOpen(null);
              }}
            >
              <span className="sidebar-lang-code">{code.toUpperCase()}</span>
              {localeLabel(code)}
            </MenuItem>
          ))}
        </IconMenu>
        <IconMenu
          open={open === "theme"}
          label={`${t("app.theme")}: ${themeLabel(t, themePref)}`}
          onToggle={() => setOpen((v) => (v === "theme" ? null : "theme"))}
          icon={<ThemeGlyph pref={themePref} />}
        >
          {(["auto", "light", "dark", "xmas", "halloween", "starwars"] as const).map((value) => {
            const locked = value === "starwars" && !starwars;
            return (
            <MenuItem
              key={value}
              selected={themePref === value}
              disabled={locked}
              onPick={() => {
                if (locked) return;
                onThemeChange(value);
                setOpen(null);
              }}
            >
              <ThemeGlyph pref={value} />
              {locked ? t("app.theme.starwarsLocked") : themeLabel(t, value)}
            </MenuItem>
            );
          })}
        </IconMenu>
        <IconMenu
          open={open === "scale"}
          label={`${t("app.scale")}: ${uiScale === "auto" ? t("app.scale.auto") : `${uiScale}%`}`}
          onToggle={() => setOpen((v) => (v === "scale" ? null : "scale"))}
          icon={<IconScale />}
        >
          {UI_SCALES.map((value) => (
            <MenuItem
              key={String(value)}
              selected={uiScale === value}
              onPick={() => {
                onUiScaleChange(value);
                setOpen(null);
              }}
            >
              {value === "auto" ? t("app.scale.auto") : `${value}%`}
            </MenuItem>
          ))}
        </IconMenu>
        <IconMenu
          open={open === "keys"}
          label={t("keys.title")}
          onToggle={() => setOpen((v) => (v === "keys" ? null : "keys"))}
          icon={<IconKeys />}
        >
          <div className="shortcut-list" role="note">
            <p className="shortcut-row">
              <kbd>Backspace</kbd>
              <span>{t("keys.back")}</span>
            </p>
            <p className="shortcut-row">
              <span className="shortcut-combo">
                <kbd>Alt</kbd>+<kbd>←</kbd>
              </span>
              <span>{t("keys.browserBack")}</span>
            </p>
            <p className="shortcut-row">
              <span className="shortcut-combo">
                <kbd>Alt</kbd>+<kbd>W</kbd>
              </span>
              <span>{t("keys.closeTab")}</span>
            </p>
            <p className="shortcut-row">
              <span className="shortcut-combo">
                <kbd>Alt</kbd>+<kbd>Q</kbd>
              </span>
              <span>{t("keys.closeOtherTabs")}</span>
            </p>
            <p className="shortcut-row">
              <span className="shortcut-combo">
                <kbd>Alt</kbd>+<kbd>H</kbd>
              </span>
              <span>{t("keys.hideDash")}</span>
            </p>
          </div>
        </IconMenu>
        <button
          type="button"
          className="app-icon-btn"
          aria-label={t("about.title")}
          onClick={() => {
            setOpen(null);
            setAboutOpen(true);
          }}
        >
          <IconInfo />
        </button>
      </div>
      <div className="sidebar-footer-version-row">
        <button type="button" className="sidebar-footer-version" onClick={onVersionClick}>
          <span>{t("app.release", { version: APP_VERSION })}</span>
          <span>{t("app.releaseDate", { date: formatDate(APP_RELEASE_DATE) })}</span>
        </button>
        <button
          type="button"
          className={`app-icon-btn${airOn ? " is-live" : ""}`}
          title={t("phone.title")}
          aria-label={t("phone.title")}
          onClick={() => {
            setOpen(null);
            setPhoneOpen(true);
          }}
        >
          <IconPhone />
        </button>
        <button
          type="button"
          className="app-icon-btn"
          title={windowModeLabel(t, windowMode)}
          aria-label={windowModeLabel(t, windowMode)}
          onClick={() => {
            const next = nextWindowMode(windowMode);
            setWindowMode(next);
            saveWindowMode(next);
            void applyWindowMode(next);
          }}
        >
          {windowMode === "exclusive" ? <IconExclusive /> : <IconFullscreen />}
        </button>
      </div>
      {downloadsOpen ? <DownloadCenter onClose={() => setDownloadsOpen(false)} /> : null}
      {aboutOpen ? <AboutDialog onClose={() => setAboutOpen(false)} /> : null}
      {phoneOpen ? (
        <PhoneDialog onClose={() => setPhoneOpen(false)} onRunning={setAirOn} />
      ) : null}
      {warehouseOpen ? (
        <WarehouseDialog
          starwarsUnlocked={starwars}
          onLockStarWars={() => {
            const next = lockStarWars();
            setStarwars(false);
            if (themePref === "starwars") onThemeChange(next);
          }}
          onClose={() => setWarehouseOpen(false)}
        />
      ) : null}
    </div>
  );
}

export function SetupCornerTools({
  themePref,
  onThemeChange,
}: {
  themePref: ThemePreference;
  onThemeChange: (value: ThemePreference) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [starwars, setStarwars] = useState(() => isStarWarsUnlocked());
  const [windowMode, setWindowMode] = useState<WindowMode>(() => loadWindowMode());
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onWars() {
      setStarwars(isStarWarsUnlocked());
    }
    window.addEventListener("lego-warehouse-starwars", onWars);
    return () => window.removeEventListener("lego-warehouse-starwars", onWars);
  }, []);

  useEffect(() => {
    if (!open) return;
    function onDoc(event: MouseEvent) {
      const target = event.target as Node;
      if (rootRef.current?.contains(target)) return;
      if ((target as HTMLElement).closest?.(".app-popover")) return;
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return createPortal(
    <div ref={rootRef} className="app-setup-theme">
      <IconMenu
        open={open}
        label={`${t("app.theme")}: ${themeLabel(t, themePref)}`}
        onToggle={() => setOpen((value) => !value)}
        icon={<ThemeGlyph pref={themePref} />}
      >
        {(["auto", "light", "dark", "xmas", "halloween", "starwars"] as const).map((value) => {
          const locked = value === "starwars" && !starwars;
          return (
            <MenuItem
              key={value}
              selected={themePref === value}
              disabled={locked}
              onPick={() => {
                if (locked) return;
                onThemeChange(value);
                setOpen(false);
              }}
            >
              <ThemeGlyph pref={value} />
              {locked ? t("app.theme.starwarsLocked") : themeLabel(t, value)}
            </MenuItem>
          );
        })}
      </IconMenu>
      <button
        type="button"
        className="app-icon-btn"
        title={windowModeLabel(t, windowMode)}
        aria-label={windowModeLabel(t, windowMode)}
        onClick={() => {
          const next = nextWindowMode(windowMode);
          setWindowMode(next);
          saveWindowMode(next);
          void applyWindowMode(next);
        }}
      >
        {windowMode === "exclusive" ? <IconExclusive /> : <IconFullscreen />}
      </button>
    </div>,
    document.body,
  );
}

function windowModeLabel(
  t: (
    key: "window.mode.windowed" | "window.mode.fullscreen" | "window.mode.exclusive",
  ) => string,
  mode: WindowMode,
): string {
  if (mode === "exclusive") return t("window.mode.exclusive");
  if (mode === "fullscreen") return t("window.mode.fullscreen");
  return t("window.mode.windowed");
}

function themeLabel(
  t: (
    key:
      | "app.theme.auto"
      | "app.theme.light"
      | "app.theme.dark"
      | "app.theme.xmas"
      | "app.theme.halloween"
      | "app.theme.starwars",
  ) => string,
  pref: ThemePreference,
): string {
  if (pref === "light") return t("app.theme.light");
  if (pref === "dark") return t("app.theme.dark");
  if (pref === "xmas") return t("app.theme.xmas");
  if (pref === "halloween") return t("app.theme.halloween");
  if (pref === "starwars") return t("app.theme.starwars");
  return t("app.theme.auto");
}

function IconMenu({
  open,
  label,
  onToggle,
  icon,
  children,
}: {
  open: boolean;
  label: string;
  onToggle: () => void;
  icon: ReactNode;
  children: ReactNode;
}) {
  const menuId = useId();
  const btnRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ left: number; bottom: number } | null>(null);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) {
      setPos(null);
      return;
    }
    const rect = btnRef.current.getBoundingClientRect();
    const menuWidth = 16 * 16;
    let left = rect.left;
    if (left + menuWidth > window.innerWidth - 8) {
      left = Math.max(8, rect.right - menuWidth);
    }
    setPos({
      left,
      bottom: window.innerHeight - rect.top + 6,
    });
  }, [open]);

  return (
    <div className="sidebar-icon-wrap">
      <button
        ref={btnRef}
        type="button"
        className="app-icon-btn"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={onToggle}
      >
        {icon}
      </button>
      {open && pos
        ? createPortal(
            <div
              id={menuId}
              className="app-popover is-portal"
              role="menu"
              style={{ left: pos.left, bottom: pos.bottom }}
            >
              {children}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function MenuItem({
  selected,
  disabled,
  onPick,
  children,
}: {
  selected: boolean;
  disabled?: boolean;
  onPick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={selected}
      aria-disabled={disabled || undefined}
      disabled={disabled}
      className={`app-popover-item${selected ? " is-selected" : ""}`}
      onClick={onPick}
    >
      {children}
    </button>
  );
}

function ThemeGlyph({ pref }: { pref: ThemePreference }) {
  if (pref === "light") return <IconSun />;
  if (pref === "dark") return <IconMoon />;
  if (pref === "xmas") return <IconXmas />;
  if (pref === "halloween") return <IconHalloween />;
  if (pref === "starwars") return <IconMoon />;
  return <IconAuto />;
}

function IconUser() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8">
      <circle cx="12" cy="8" r="3.2" />
      <path d="M5 19c1.4-3 3.8-4.5 7-4.5S17.6 16 19 19" />
    </svg>
  );
}

function IconSun() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v1.6M12 19.4V21M4.2 4.2l1.1 1.1M18.7 18.7l1.1 1.1M3 12h1.6M19.4 12H21M4.2 19.8l1.1-1.1M18.7 5.3l1.1-1.1" />
    </svg>
  );
}

function IconMoon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M16 3a8 8 0 1 0 5 13 7 7 0 0 1-5-13Z" />
    </svg>
  );
}

function IconAuto() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8">
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4v16" />
      <path d="M12 4a8 8 0 0 0 0 16Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

function IconXmas() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M12 3 6 11h3L5 18h14l-4-7h3L12 3Z" />
      <path d="M10 21h4" />
    </svg>
  );
}

function IconHalloween() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M12 4c4.4 0 8 4.2 8 9.4C20 18 16.4 21 12 21S4 18 4 13.4C4 8.2 7.6 4 12 4Z" />
      <path d="M9 11 8 9l2 1M15 11l1-2-2 1M9 16c1 .8 2 1.2 3 1.2S14 16.8 15 16" />
    </svg>
  );
}

function IconScale() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M4 20V10M4 20h16" />
      <path d="M4 16h7V8h9V4H11" />
    </svg>
  );
}

function IconKeys() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8">
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M7 10h.01M11 10h.01M15 10h2M7 14h4M13 14h4" />
    </svg>
  );
}

function IconFullscreen() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M8 4H4v4M16 4h4v4M4 16v4h4M20 16v4h-4" />
    </svg>
  );
}

function IconExclusive() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M9 3v18M3 9h6" />
    </svg>
  );
}

function IconPhone() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8">
      <rect x="7" y="3" width="10" height="18" rx="2" />
      <path d="M11 18h2" />
    </svg>
  );
}

function IconDownload() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M12 5v10" />
      <path d="m7 11 5 5 5-5" />
      <path d="M5 19h14" />
    </svg>
  );
}

function IconInfo() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8">
      <circle cx="12" cy="12" r="8" />
      <path d="M12 11v5" />
      <circle cx="12" cy="8" r="0.7" fill="currentColor" stroke="none" />
    </svg>
  );
}
