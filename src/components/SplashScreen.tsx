import { useEffect, useState } from "react";
import { useI18n } from "../i18n";
import { splashTheme, type ResolvedTheme } from "../lib/theme";

export function hideAppSplash(): void {
  const el = document.getElementById("app-splash");
  if (!el || el.classList.contains("is-done")) return;
  el.classList.add("is-done");
  window.setTimeout(() => el.remove(), 320);
}

export function SplashScreen() {
  const { t } = useI18n();
  const [theme] = useState<ResolvedTheme>(() => splashTheme());
  useEffect(() => {
    const splash = document.getElementById("app-splash");
    splash?.setAttribute("aria-hidden", "true");
    document.documentElement.dataset.splash = theme;
  }, [theme]);
  return (
    <div className="app-splash" data-splash={theme} role="status" aria-live="polite">
      <img
        src="/app-icon.png"
        alt=""
        className="app-splash-icon"
        width={96}
        height={96}
        decoding="async"
      />
      <p className="app-splash-name">{t("app.name")}</p>
      <span className="app-splash-spinner" aria-hidden />
      <div className="app-splash-bar" aria-hidden>
        <div className="app-splash-bar-fill" />
      </div>
      <p className="app-splash-copy">{t("app.loadingEta")}</p>
    </div>
  );
}
