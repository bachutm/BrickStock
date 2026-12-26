import { useEffect, useState } from "react";
import { check } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { ChangelogDialog } from "./ChangelogDialog";
import { useI18n } from "../i18n";
import { subscribeAccountProbe, type AccountProbeRow } from "../lib/accountProbe";
import { GITHUB_URL } from "../lib/appMeta";
import { hasUnseenChangelog, readSeenVersion } from "../lib/changelog";
import { latestGithubDownloadUrl } from "../lib/githubUpdate";
import { openExternalUrl } from "../lib/skuLinks";

type Status = "current" | "available" | "unknown" | "downloading" | "restart";

export function GithubUpdateDock({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { t } = useI18n();
  const [status, setStatus] = useState<Status>("unknown");
  const [latest, setLatest] = useState<string | undefined>();
  const [percent, setPercent] = useState<number | null>(null);
  const [whatsNew, setWhatsNew] = useState(false);
  const [seenAt, setSeenAt] = useState<string | null>(null);
  const [panel, setPanel] = useState(false);
  const [probe, setProbe] = useState<AccountProbeRow[]>([]);

  useEffect(() => subscribeAccountProbe((value) => setProbe(value?.rows ?? [])), []);

  useEffect(() => {
    if (!hasUnseenChangelog()) return;
    setSeenAt(readSeenVersion());
    setWhatsNew(false);
  }, []);

  async function runCheck(install: boolean) {
    try {
      const update = await check();
      if (!update) {
        setStatus("current");
        setLatest(undefined);
        return;
      }
      setLatest(update.version);
      setStatus("available");
      if (!install || window.location.port === "1420") return;
      setStatus("downloading");
      let downloaded = 0;
      let total = 0;
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") {
          downloaded = 0;
          total = event.data.contentLength ?? 0;
          setPercent(total ? 0 : null);
        } else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          if (total > 0) setPercent(Math.min(99, Math.round((downloaded / total) * 100)));
        } else if (event.event === "Finished") {
          setPercent(100);
        }
      });
      setStatus("restart");
      await relaunch();
    } catch {
      setStatus("unknown");
    }
  }

  useEffect(() => {
    void runCheck(true);
  }, []);

  const label =
    status === "downloading"
      ? t("dash.updateDownloading", {
          pct: percent != null ? String(percent) : "…",
        })
      : status === "restart"
        ? t("dash.updateRestart")
        : status === "available"
          ? t("dash.updateAvailable", { version: latest ?? "" }).trim()
          : status === "current"
            ? t("dash.updateCurrent")
            : t("dash.updateUnknown");

  const kind =
    status === "current" ? "ok" : status === "unknown" ? "warn" : "dl";

  const accountPhase =
    probe.length === 0 ? "idle" : probe.every((row) => row.ok) ? "ok" : "bad";
  const names: Record<AccountProbeRow["id"], string> = {
    bricklink: "BrickLink",
    brickowl: "BrickOwl",
    rebrickable: "Rebrickable",
  };

  return (
    <>
      {panel ? (
        <div className="status-panel" role="dialog" aria-label={t("dash.statusTitle")}>
          <strong>{t("dash.statusTitle")}</strong>
          <button
            type="button"
            className="text-left text-sm hover:underline"
            onClick={() => void openExternalUrl(GITHUB_URL)}
          >
            {label}
          </button>
          <button
            type="button"
            className="app-btn app-btn-secondary"
            onClick={() => void runCheck(true)}
          >
            {t("dash.updateForce")}
          </button>
          {status === "current" ? (
            <button
              type="button"
              className="app-btn app-btn-secondary"
              onClick={() => void latestGithubDownloadUrl().then((url) => openExternalUrl(url))}
            >
              {t("dash.updateRedownload")}
            </button>
          ) : null}
          {status === "available" ? (
            <button
              type="button"
              className="app-btn app-btn-secondary"
              onClick={() => void runCheck(true)}
            >
              {t("dash.updateCheck")}
            </button>
          ) : null}
          {probe.length === 0 ? null : (
            probe.map((row) => (
              <button
                key={row.id}
                type="button"
                className="text-left text-sm hover:underline"
                onClick={onOpenSettings}
              >
                {row.ok ? "OK" : "!"} {names[row.id]}
                {row.ok ? "" : ` — ${row.detail}`}
              </button>
            ))
          )}
          <button type="button" className="app-btn app-btn-secondary" onClick={() => setPanel(false)}>
            {t("common.close")}
          </button>
        </div>
      ) : null}
      <div className="update-dock" role="status" aria-label={t("dash.statusTitle")}>
        {seenAt ? (
          <button type="button" className="update-whats-new" onClick={() => setWhatsNew(true)}>
            {t("dash.whatsNew")}
          </button>
        ) : null}
        <button
          type="button"
          className={`update-icon is-${
            kind === "dl" ? "dl" : accountPhase === "bad" || kind === "warn" ? "warn" : "ok"
          }`}
          title={`${label}${
            accountPhase === "idle"
              ? ""
              : ` · ${accountPhase === "ok" ? t("dash.accountsOk") : t("dash.accountsBad")}`
          }`}
          onClick={() => setPanel(true)}
        >
          {kind === "dl" ? (
            <IconDownload />
          ) : accountPhase === "bad" || kind === "warn" ? (
            <IconWarn />
          ) : (
            <IconCheck />
          )}
        </button>
      </div>
      {whatsNew ? (
        <ChangelogDialog
          since={seenAt}
          onClose={() => {
            setWhatsNew(false);
            setSeenAt(null);
          }}
        />
      ) : null}
    </>
  );
}

function IconCheck() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12 3 3 5-6" />
    </svg>
  );
}

function IconDownload() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M12 5v10" />
      <path d="m7 11 5 5 5-5" />
      <path d="M5 19h14" />
    </svg>
  );
}

function IconWarn() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
      <path d="m10.3 4.7-7.2 12.5A2 2 0 0 0 4.8 20h14.4a2 2 0 0 0 1.7-2.8L13.7 4.7a2 2 0 0 0-3.4 0Z" />
    </svg>
  );
}
