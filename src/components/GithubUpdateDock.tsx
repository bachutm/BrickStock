import { useEffect, useRef, useState } from "react";
import { check } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { ChangelogDialog } from "./ChangelogDialog";
import { StatusOk } from "./StatusOk";
import { useI18n } from "../i18n";
import { subscribeAccountProbe, type AccountProbeRow } from "../lib/accountProbe";
import { APP_VERSION, GITHUB_URL } from "../lib/appMeta";
import { errorMessage } from "../lib/api";
import { hasUnseenChangelog, readSeenVersion } from "../lib/changelog";
import { notifyDataChanged } from "../lib/dataEvents";
import { formatDateTime } from "../lib/date";
import { loadDownloadAt } from "../lib/downloadStamp";
import { enqueueFetchBatch, requestApiCancel } from "../lib/fetchQueue";
import { listInventory } from "../lib/inventoryApi";
import { listLocations } from "../lib/locationsApi";
import { locationLabel } from "../lib/locationLabel";
import { loadPriceStamp } from "../lib/priceFetchStamp";
import { listWishlist } from "../lib/productsApi";
import {
  connectedAccountsStatus,
  fetchCatalogPhotosForSkus,
  fetchImportMinifigSkus,
  refreshInventoryPrices,
  refreshInventoryPricesBrickowl,
  refreshWantedPrices,
  refreshWantedPricesBrickowl,
} from "../lib/settingsApi";
import {
  setDownloadHiddenToPanel,
  subscribeDownloadUi,
} from "../lib/downloadUi";
import { subscribeFetchQueue, type FetchQueueState } from "../lib/fetchQueue";
import { subscribeApiProgress, type ApiProgress } from "../lib/apiProgress";
import type { Location } from "../types/location";
import { openExternalUrl } from "../lib/skuLinks";
import { loadWantedBlUsed, loadWantedBoUsed } from "../lib/wantedPrefs";

type Status = "current" | "available" | "unknown" | "downloading" | "restart";

export function GithubUpdateDock({
  onOpenSettings,
  compact = false,
  downloading = false,
}: {
  onOpenSettings: () => void;
  compact?: boolean;
  downloading?: boolean;
}) {
  const { t } = useI18n();
  const [status, setStatus] = useState<Status>("unknown");
  const [latest, setLatest] = useState<string | undefined>();
  const [percent, setPercent] = useState<number | null>(null);
  const [whatsNew, setWhatsNew] = useState(false);
  const [seenAt, setSeenAt] = useState<string | null>(null);
  const [panel, setPanel] = useState(false);
  const [probe, setProbe] = useState<AccountProbeRow[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const hideTimer = useRef<number | null>(null);
  const [locations, setLocations] = useState<Location[]>([]);
  const [ask, setAsk] = useState(false);
  const [pickedLocs, setPickedLocs] = useState<number[]>([]);
  const [kinds, setKinds] = useState({
    pricesBl: false,
    pricesBo: false,
    photos: false,
    minifigs: false,
  });
  const [queue, setQueue] = useState<FetchQueueState>({
    current: null,
    pending: [],
    cancelling: false,
  });
  const [hiddenPanel, setHiddenPanel] = useState(false);
  const [progress, setProgress] = useState<ApiProgress | null>(null);

  useEffect(() => subscribeFetchQueue(setQueue), []);
  useEffect(() => subscribeDownloadUi(setHiddenPanel), []);
  useEffect(() => subscribeApiProgress(setProgress), []);
  useEffect(() => {
    void listLocations()
      .then((rows) => {
        setLocations(rows);
        setPickedLocs(rows.map((row) => row.id));
      })
      .catch(() => undefined);
  }, []);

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

  useEffect(() => {
    if (!panel) return;
    if (busy || ask || queue.current || downloading) return;
    const arm = () => {
      if (hideTimer.current != null) window.clearTimeout(hideTimer.current);
      hideTimer.current = window.setTimeout(() => setPanel(false), 3000);
    };
    const node = panelRef.current;
    arm();
    node?.addEventListener("mouseenter", () => {
      if (hideTimer.current != null) window.clearTimeout(hideTimer.current);
    });
    node?.addEventListener("mouseleave", arm);
    return () => {
      if (hideTimer.current != null) window.clearTimeout(hideTimer.current);
    };
  }, [panel, busy, ask, queue.current, downloading]);

  function openAsk(kind?: "pricesBl" | "pricesBo" | "photos" | "minifigs") {
    setPanel(true);
    setAsk(true);
    setKinds({
      pricesBl: kind === "pricesBl" || kind == null,
      pricesBo: kind === "pricesBo" || kind == null,
      photos: kind === "photos" || kind == null,
      minifigs: kind === "minifigs" || kind == null,
    });
  }

  async function runDownload() {
    const locationIds = pickedLocs.length > 0 ? pickedLocs : locations.map((row) => row.id);
    setAsk(false);
    setBusy("run");
    setError(null);
    setNote(null);
    setDownloadHiddenToPanel(false);
    try {
      const jobs: Array<{ kind: "prices" | "photos" | "sku"; label: string; run: () => Promise<void> }> = [];
      if (kinds.pricesBl) {
        jobs.push({
          kind: "prices",
          label: t("downloads.pricesBl"),
          run: async () => {
            const accounts = await connectedAccountsStatus();
            if (!accounts.bricklink.connected) return;
            await refreshWantedPrices(loadWantedBlUsed());
            await refreshInventoryPrices(locationIds);
          },
        });
      }
      if (kinds.pricesBo) {
        jobs.push({
          kind: "prices",
          label: t("downloads.pricesBo"),
          run: async () => {
            const accounts = await connectedAccountsStatus();
            if (!accounts.brickowl.connected) return;
            await refreshWantedPricesBrickowl(loadWantedBoUsed());
            await refreshInventoryPricesBrickowl(locationIds);
          },
        });
      }
      if (kinds.photos) {
        jobs.push({
          kind: "photos",
          label: t("downloads.photos"),
          run: async () => {
            const stockLists = await Promise.all(
              (locationIds.length > 0 ? locationIds : [null]).map((locationId) =>
                listInventory({ status: "IN_STOCK", locationId }),
              ),
            );
            const wanted = await listWishlist();
            const skus = [
              ...new Set(
                [...stockLists.flat().map((item) => item.productSku), ...wanted.map((row) => row.sku)].filter(
                  Boolean,
                ),
              ),
            ];
            if (skus.length > 0) await fetchCatalogPhotosForSkus(skus);
          },
        });
      }
      if (kinds.minifigs) {
        jobs.push({
          kind: "sku",
          label: t("downloads.minifigs"),
          run: async () => {
            await fetchImportMinifigSkus(null);
          },
        });
      }
      if (jobs.length === 0) return;
      const batch = await enqueueFetchBatch(jobs);
      if (batch !== "ran") {
        setNote(batch === "queued" ? t("api.capQueued") : null);
        return;
      }
      notifyDataChanged();
      setTick((n) => n + 1);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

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
  void tick;

  const fetchBusy = Boolean(busy || downloading || queue.current || queue.pending.length > 0);

  useEffect(() => {
    if (fetchBusy && !hiddenPanel) setPanel(true);
  }, [fetchBusy, hiddenPanel]);
  const iconBtn = `update-icon is-${
    fetchBusy || kind === "dl" ? "dl" : accountPhase === "bad" || kind === "warn" ? "warn" : "ok"
  }`;

  return (
    <>
      {panel ? (
        <div ref={panelRef} className="status-panel" role="dialog" aria-label={t("dash.statusTitle")}>
          <div className="status-panel-head">
            <strong>{t("dash.statusTitle")}</strong>
            <button type="button" className="app-muted hover:underline" onClick={() => setPanel(false)}>
              {t("common.close")}
            </button>
          </div>
          <div className="status-panel-section">
            <p className="status-panel-label">{t("dash.updateCheck")}</p>
            <div className="status-panel-grid is-3">
              <button type="button" className="status-icon-btn" title={`${t("dash.updateCheck")} ${APP_VERSION}`} onClick={() => void runCheck(true)}>
                <IconVersion />
                <span>{latest ?? APP_VERSION}</span>
              </button>
              <button type="button" className="status-icon-btn" title="GitHub" onClick={() => void openExternalUrl(GITHUB_URL)}>
                <IconGithub />
                <span>GitHub</span>
              </button>
              <button
                type="button"
                className="status-icon-btn"
                title={t("dash.updateRedownload")}
                onClick={() => {
                  void (async () => {
                    await runCheck(true);
                    const update = await check().catch(() => null);
                    if (update) return;
                    setNote(t("dash.updateSameVersion"));
                  })();
                }}
              >
                <IconDownload />
                <span>{t("dash.updateRedownload")}</span>
              </button>
            </div>
          </div>
          <div className="status-panel-section">
            <p className="status-panel-label">{t("settings.accounts")}</p>
            <div className="status-panel-grid is-3">
              {(["bricklink", "brickowl", "rebrickable"] as const).map((id) => {
                const row = probe.find((item) => item.id === id);
                return (
                  <button
                    key={id}
                    type="button"
                    className="status-icon-btn"
                    title={row ? `${names[id]} ${row.ok ? "OK" : row.detail}` : names[id]}
                    onClick={onOpenSettings}
                  >
                    <span>{names[id]}</span>
                    <span style={{ color: row ? (row.ok ? "#30d158" : "var(--danger)") : "var(--text-secondary)" }}>
                      {row ? (row.ok ? "OK" : "!") : "—"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="status-panel-section">
            <p className="status-panel-label">{t("downloads.title")}</p>
            {ask ? (
              <div className="flex flex-col gap-2 text-sm">
                <p className="font-medium">{t("downloads.askTitle")}</p>
                <p className="app-muted text-xs">{t("downloads.askWarehouses")}</p>
                {locations.map((location) => (
                  <label key={location.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={pickedLocs.includes(location.id)}
                      onChange={() =>
                        setPickedLocs((current) =>
                          current.includes(location.id)
                            ? current.filter((id) => id !== location.id)
                            : [...current, location.id],
                        )
                      }
                    />
                    {locationLabel(location)}
                  </label>
                ))}
                <p className="app-muted text-xs">{t("downloads.askKinds")}</p>
                {(
                  [
                    ["pricesBl", "downloads.pricesBl"],
                    ["pricesBo", "downloads.pricesBo"],
                    ["photos", "downloads.photos"],
                    ["minifigs", "downloads.minifigs"],
                  ] as const
                ).map(([id, key]) => (
                  <label key={id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={kinds[id]}
                      onChange={() => setKinds((current) => ({ ...current, [id]: !current[id] }))}
                    />
                    {t(key)}
                  </label>
                ))}
                <div className="flex gap-2">
                  <button type="button" className="app-btn app-btn-primary" onClick={() => void runDownload()}>
                    {t("downloads.run")}
                  </button>
                  <button type="button" className="app-btn app-btn-secondary" onClick={() => setAsk(false)}>
                    {t("common.cancel")}
                  </button>
                </div>
              </div>
            ) : (
              <div className="status-panel-grid">
                <button
                  type="button"
                  className="status-icon-btn"
                  title={stampTitle("pricesBl")}
                  disabled={busy != null}
                  onClick={() => openAsk("pricesBl")}
                >
                  <IconPrices />
                  <span>{busy != null ? "…" : `BrickLink · ${stampShort("pricesBl")}`}</span>
                </button>
                <button
                  type="button"
                  className="status-icon-btn"
                  title={stampTitle("pricesBo")}
                  disabled={busy != null}
                  onClick={() => openAsk("pricesBo")}
                >
                  <IconPrices />
                  <span>{busy != null ? "…" : `BrickOwl · ${stampShort("pricesBo")}`}</span>
                </button>
                <button
                  type="button"
                  className="status-icon-btn"
                  title={stampTitle("photos")}
                  disabled={busy != null}
                  onClick={() => openAsk("photos")}
                >
                  <IconPhotos />
                  <span>{busy != null ? "…" : stampShort("photos")}</span>
                </button>
                <button
                  type="button"
                  className="status-icon-btn"
                  title={stampTitle("minifigs")}
                  disabled={busy != null}
                  onClick={() => openAsk("minifigs")}
                >
                  <IconMinifigs />
                  <span>{busy != null ? "…" : stampShort("minifigs")}</span>
                </button>
              </div>
            )}
            {fetchBusy ? (
              <div className="flex flex-col gap-2 text-sm">
                <p>
                  {t("downloads.busy")}
                  {queue.current ? ` · ${queue.current.label}` : ""}
                </p>
                {progress && progress.total > 0 ? (
                  <p className="app-muted">
                    {t("api.progress", {
                      sku: progress.sku || "—",
                      current: progress.current,
                      total: progress.total,
                    })}
                  </p>
                ) : (
                  <p className="app-muted">{t("api.waiting")}</p>
                )}
                {queue.pending.length > 0 ? (
                  <p className="app-muted">{t("api.queue", { n: queue.pending.length })}</p>
                ) : null}
                {progress && progress.total > 0 ? (
                  <div className="api-progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((progress.current / progress.total) * 100)}>
                    <div
                      className="api-progress-bar"
                      style={{ width: `${Math.min(100, Math.round((progress.current / progress.total) * 100))}%` }}
                    />
                  </div>
                ) : (
                  <div className="api-progress">
                    <div className="api-progress-bar is-wait" />
                  </div>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="app-btn app-btn-secondary"
                    onClick={() => {
                      setPanel(false);
                      setDownloadHiddenToPanel(true);
                    }}
                  >
                    {t("api.hidePanel")}
                  </button>
                  <button
                    type="button"
                    className="app-btn app-btn-secondary"
                    onClick={() => void requestApiCancel()}
                  >
                    {t("api.cancel")}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
          <p className="app-muted text-xs">{label}</p>
          {note ? <p className="text-sm">{note}</p> : null}
          <StatusOk tone="error" text={error} onClose={() => setError(null)} />
        </div>
      ) : null}
      <div className={compact ? "update-dock is-compact" : "update-dock"} role="status" aria-label={t("dash.statusTitle")}>
        {seenAt && !compact ? (
          <button type="button" className="update-whats-new" onClick={() => setWhatsNew(true)}>
            {t("dash.whatsNew")}
          </button>
        ) : null}
        <button
          type="button"
          className={iconBtn}
          title={`${fetchBusy ? t("downloads.busy") : label}${
            accountPhase === "idle"
              ? ""
              : ` · ${accountPhase === "ok" ? t("dash.accountsOk") : t("dash.accountsBad")}`
          }`}
          onClick={() => {
            setPanel(true);
            if (hiddenPanel) setDownloadHiddenToPanel(false);
          }}
        >
          {fetchBusy || kind === "dl" ? (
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

  function stampShort(kind: "pricesBl" | "pricesBo" | "photos" | "minifigs"): string {
    const at = stampAt(kind);
    return at ? formatDateTime(at) : t("downloads.never");
  }

  function stampTitle(kind: "pricesBl" | "pricesBo" | "photos" | "minifigs"): string {
    const at = stampAt(kind);
    const name =
      kind === "pricesBl"
        ? t("downloads.pricesBl")
        : kind === "pricesBo"
          ? t("downloads.pricesBo")
          : kind === "photos"
            ? t("downloads.photos")
            : t("downloads.minifigs");
    return at ? `${name} · ${t("downloads.last", { when: formatDateTime(at) })}` : `${name} · ${t("downloads.never")}`;
  }

  function stampAt(kind: "pricesBl" | "pricesBo" | "photos" | "minifigs"): string | null {
    if (kind === "photos") return loadDownloadAt("photos");
    if (kind === "minifigs") return loadDownloadAt("minifigs");
    const source = kind === "pricesBo" ? "BrickOwl" : "BrickLink";
    const stamps = [
      loadPriceStamp("wanted", source)?.at,
      loadPriceStamp("inventory", source)?.at,
    ].filter((value): value is string => Boolean(value));
    if (stamps.length === 0) return null;
    return stamps.reduce((a, b) => (a > b ? a : b));
  }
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

function IconVersion() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v5" />
      <path d="M12 16h.01" />
    </svg>
  );
}

function IconGithub() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
      <path d="M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.7c-2.8.6-3.4-1.2-3.4-1.2-.4-1.1-1.1-1.4-1.1-1.4-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.7.4-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5a3.9 3.9 0 0 1 1-2.7 3.6 3.6 0 0 1 .1-2.6s.8-.3 2.7 1a9.3 9.3 0 0 1 5 0c1.9-1.3 2.7-1 2.7-1a3.6 3.6 0 0 1 .1 2.6 3.9 3.9 0 0 1 1 2.7c0 3.9-2.3 4.7-4.6 5 .4.3.7.9.7 1.8v2.6c0 .3.2.6.7.5A10 10 0 0 0 12 2Z" />
    </svg>
  );
}

function IconPrices() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M12 3v18" />
      <path d="M16 7H10a3 3 0 0 0 0 6h4a3 3 0 0 1 0 6H8" />
    </svg>
  );
}

function IconPhotos() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.5" />
      <path d="m21 16-5-5-8 8" />
    </svg>
  );
}

function IconMinifigs() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="8" r="3" />
      <path d="M6 20c1.5-4 10.5-4 12 0" />
    </svg>
  );
}

