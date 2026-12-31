import { useI18n } from "../../i18n";
import { autoDataLayout } from "../../lib/dataRoot";

export type PathsMode = "auto" | "manual";

export function DataPathsMode({
  mode,
  onMode,
  root,
  onPickRoot,
  disabled,
}: {
  mode: PathsMode;
  onMode: (mode: PathsMode) => void;
  root: string;
  onPickRoot: () => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const layout = root.trim() ? autoDataLayout(root) : null;
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={`app-btn ${mode === "auto" ? "app-btn-primary" : "app-btn-secondary"}`}
          disabled={disabled}
          onClick={() => onMode("auto")}
        >
          {t("setup.pathsAuto")}
        </button>
        <button
          type="button"
          className={`app-btn ${mode === "manual" ? "app-btn-primary" : "app-btn-secondary"}`}
          disabled={disabled}
          onClick={() => onMode("manual")}
        >
          {t("setup.pathsManual")}
        </button>
      </div>
      <p className="app-muted">{mode === "auto" ? t("setup.pathsAutoHint") : t("setup.pathsManualHint")}</p>
      {mode === "auto" ? (
        <div className="app-path-row">
          <span className="app-muted">{t("setup.pathsRoot")}</span>
          <span className="app-path-value">{root.trim() || "…"}</span>
          <button
            type="button"
            className="app-btn app-btn-secondary w-fit"
            disabled={disabled}
            onClick={onPickRoot}
          >
            {t("setup.pickFolder")}
          </button>
          {layout ? (
            <ul className="app-muted list-disc space-y-1 pl-5 text-xs">
              <li>
                {t("setup.dbFile")}: {layout.dbPath}
              </li>
              <li>
                {t("setup.secretsDir")}: {layout.secretsDir}
              </li>
              <li>
                {t("setup.backupsDir")}: {layout.backupsDir}
              </li>
              <li>
                {t("settings.catalogImagesDir")}: {layout.catalogImagesDir}
              </li>
              <li>
                {t("settings.accountingDocsDir")}: {layout.accountingDocsDir}
              </li>
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
