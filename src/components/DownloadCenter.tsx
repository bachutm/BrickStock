import { useState } from "react";
import { useI18n } from "../i18n";
import { errorMessage } from "../lib/api";
import { notifyDataChanged } from "../lib/dataEvents";
import { formatDateTime } from "../lib/date";
import { loadDownloadAt } from "../lib/downloadStamp";
import { enqueueFetchBatch } from "../lib/fetchQueue";
import { listInventory } from "../lib/inventoryApi";
import { lastPricesFetchedAt } from "../lib/priceFetchStamp";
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
import { loadWantedBlUsed, loadWantedBoUsed } from "../lib/wantedPrefs";

type Props = {
  onClose: () => void;
};

export function DownloadCenter({ onClose }: Props) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  function stampLabel(at: string | null): string {
    return at ? t("downloads.last", { when: formatDateTime(at) }) : t("downloads.never");
  }

  async function run(kind: "prices" | "photos" | "minifigs") {
    setBusy(kind);
    setError(null);
    setNote(null);
    try {
      const batch = await enqueueFetchBatch([
        {
          kind: kind === "minifigs" ? "sku" : kind,
          label: t(
            kind === "prices"
              ? "downloads.prices"
              : kind === "photos"
                ? "downloads.photos"
                : "downloads.minifigs",
          ),
          run: async () => {
            if (kind === "prices") {
              const accounts = await connectedAccountsStatus();
              if (accounts.bricklink.connected) {
                await refreshWantedPrices(loadWantedBlUsed());
                await refreshInventoryPrices();
              }
              if (accounts.brickowl.connected) {
                await refreshWantedPricesBrickowl(loadWantedBoUsed());
                await refreshInventoryPricesBrickowl();
              }
              return;
            }
            if (kind === "photos") {
              const [stock, wanted] = await Promise.all([
                listInventory({ status: "IN_STOCK" }),
                listWishlist(),
              ]);
              const skus = [
                ...new Set(
                  [...stock.map((item) => item.productSku), ...wanted.map((row) => row.sku)].filter(
                    Boolean,
                  ),
                ),
              ];
              if (skus.length > 0) await fetchCatalogPhotosForSkus(skus);
              return;
            }
            await fetchImportMinifigSkus(null);
          },
        },
      ]);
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

  const rows: Array<{ id: "prices" | "photos" | "minifigs"; label: string; at: string | null }> = [
    { id: "prices", label: t("downloads.prices"), at: lastPricesFetchedAt() },
    { id: "photos", label: t("downloads.photos"), at: loadDownloadAt("photos") },
    { id: "minifigs", label: t("downloads.minifigs"), at: loadDownloadAt("minifigs") },
  ];
  void tick;

  return (
    <div className="confirm-root" role="presentation">
      <button type="button" className="confirm-backdrop" aria-label={t("common.close")} onClick={onClose} />
      <div className="app-card relative z-10 w-[min(28rem,calc(100vw-2rem))] p-4" role="dialog" aria-label={t("downloads.title")}>
        <strong>{t("downloads.title")}</strong>
        <div className="mt-3 flex flex-col gap-3">
          {rows.map((row) => (
            <div key={row.id} className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm">{row.label}</p>
                <p className="app-muted text-xs">{stampLabel(row.at)}</p>
              </div>
              <button
                type="button"
                className="app-btn app-btn-secondary"
                disabled={busy != null}
                onClick={() => void run(row.id)}
              >
                {busy === row.id ? "…" : t("downloads.run")}
              </button>
            </div>
          ))}
        </div>
        {note ? <p className="mt-3 text-sm">{note}</p> : null}
        {error ? <p className="app-error mt-3">{error}</p> : null}
        <button type="button" className="app-btn app-btn-secondary mt-4" onClick={onClose}>
          {t("common.close")}
        </button>
      </div>
    </div>
  );
}
