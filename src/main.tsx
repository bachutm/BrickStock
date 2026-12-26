import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { I18nProvider } from "./i18n";
import { CurrencyProvider } from "./lib/CurrencyProvider";
import "./index.css";
import { applyTheme, loadThemePreference, resolveTheme } from "./lib/theme";
import { applyUiScale, loadUiScale } from "./lib/uiScale";

applyTheme(resolveTheme(loadThemePreference()));
applyUiScale(loadUiScale());

const root = document.getElementById("root");
if (!root) {
  throw new Error("Brak elementu #root");
}

createRoot(root).render(
  <StrictMode>
    <I18nProvider>
      <CurrencyProvider>
        <App />
      </CurrencyProvider>
    </I18nProvider>
  </StrictMode>,
);

requestAnimationFrame(() => {
  void import("@tauri-apps/api/window")
    .then(({ getCurrentWindow }) => getCurrentWindow().show())
    .catch(() => {});
});

if (import.meta.env.VITE_E2E === "warehouse") {
  void import("./e2e/guiWarehouse").then((mod) => {
    window.setTimeout(() => {
      void mod.runGuiWarehouseE2e();
    }, 500);
  });
}
