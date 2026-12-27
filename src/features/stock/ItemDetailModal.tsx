import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useConfirm } from "../../components/ConfirmDialog";
import { SkuLink } from "../../components/SkuLink";
import { StatusOk } from "../../components/StatusOk";
import { type MessageKey, useI18n } from "../../i18n";
import { errorMessage } from "../../lib/api";
import { ConditionSelect } from "../../components/ConditionSelect";
import { conditionDisplay, formatCondition, parseCondition } from "../../lib/condition";
import { formatDate } from "../../lib/date";
import {
  addInventoryPhoto,
  deleteInventoryPhoto,
  getInventoryItem,
  getInventoryPhoto,
  listInventoryPhotos,
  readCatalogImage,
  updateInventoryItem,
  type CatalogImage,
} from "../../lib/inventoryApi";
import { fetchCatalogPhotosForSkus } from "../../lib/settingsApi";
import {
  addAccountingDoc,
  deleteAccountingDoc,
  listAccountingDocs,
  type AccountingDocRow,
} from "../../lib/accountingApi";
import { fileSrc } from "../../lib/fileSrc";
import { THUMB_PLACEHOLDER } from "../../lib/thumbPlaceholder";
import { MONEY_INPUT_MAX_LEN, limitMoneyDraft } from "../../lib/money";
import { locationLabel } from "../../lib/locationLabel";
import { listLocations } from "../../lib/locationsApi";
import { useMoney } from "../../lib/CurrencyProvider";
import type { Location } from "../../types/location";
import { ItemCodes } from "../../components/ItemCodes";
import { PriceHistoryPanel } from "../valuation/PriceHistoryPanel";
import { listStockMovements } from "../../lib/reportsApi";
import type {
  InventoryItem,
  InventoryPhotoData,
  InventoryPhotoMeta,
  InventoryStatus,
} from "../../types/inventory";
import { statusLabelKey, statusLabelKeyFromRaw } from "../../types/inventory";
import { movementTypeLabelKey, type StockMovementRow } from "../../types/reports";

type Props = {
  item: InventoryItem;
  allowPhotos?: boolean;
  onClose: () => void;
  onChanged?: (item?: InventoryItem) => void;
};

export function ItemDetailModal({
  item,
  allowPhotos = true,
  onClose,
  onChanged,
}: Props) {
  const { t } = useI18n();
  const { format, parse } = useMoney();
  const { confirm, dialog } = useConfirm();
  const [movements, setMovements] = useState<StockMovementRow[]>([]);
  const [photos, setPhotos] = useState<InventoryPhotoMeta[]>([]);
  const [previews, setPreviews] = useState<Record<number, InventoryPhotoData>>({});
  const [skuImage, setSkuImage] = useState<CatalogImage | null>(null);
  const [purchaseDocs, setPurchaseDocs] = useState<AccountingDocRow[]>([]);
  const [previewIdx, setPreviewIdx] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [locations, setLocations] = useState<Location[]>([]);
  const [current, setCurrent] = useState(item);
  const [purchasePrice, setPurchasePrice] = useState("");
  const [purchaseDate, setPurchaseDate] = useState("");
  const [purchaseSource, setPurchaseSource] = useState("");
  const [condition, setCondition] = useState("");
  const [market, setMarket] = useState("");
  const [locationId, setLocationId] = useState("");
  const [status, setStatus] = useState<InventoryStatus>("IN_STOCK");
  const [notes, setNotes] = useState("");
  const [receivedFree, setReceivedFree] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [movementRows, photoRows, catalog, docs] = await Promise.all([
        listStockMovements(200, item.id),
        listInventoryPhotos(item.id),
        readCatalogImage(item.productSku),
        listAccountingDocs().catch(() => [] as AccountingDocRow[]),
      ]);
      setMovements(movementRows);
      setPhotos(photoRows);
      setSkuImage(catalog);
      setPurchaseDocs(
        docs.filter(
          (row) =>
            row.inventoryItemId === item.id ||
            (item.purchaseId != null && row.purchaseId === item.purchaseId),
        ),
      );
      setPreviewIdx(0);
      if (photoRows.length > 0) {
        const loaded: Record<number, InventoryPhotoData> = {};
        await Promise.all(
          photoRows.map(async (photo) => {
            loaded[photo.id] = await getInventoryPhoto(photo.id);
          }),
        );
        setPreviews(loaded);
      } else {
        setPreviews({});
      }
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [item.id, item.purchaseId]);

  useEffect(() => {
    setCurrent(item);
    setEditing(false);
    setNotice(null);
  }, [item]);

  useEffect(() => {
    void load();
  }, [load]);

  function beginEdit() {
    setPurchasePrice(format(current.purchasePriceGrosze));
    setPurchaseDate(current.purchaseDate ?? "");
    setPurchaseSource(current.purchaseSource ?? "");
    setCondition(
      formatCondition(
        parseCondition(current.conditionLabel).grade,
        parseCondition(current.conditionLabel).completeness,
      ) || current.conditionLabel || "",
    );
    setMarket(format(current.marketValueGrosze));
    setLocationId(current.locationId ? String(current.locationId) : "");
    setStatus(current.status === "RESERVED" ? "RESERVED" : "IN_STOCK");
    setNotes(current.notes ?? "");
    setReceivedFree(Boolean(current.receivedFree));
    setEditing(true);
    setNotice(null);
    void listLocations()
      .then(setLocations)
      .catch((err: unknown) => setError(errorMessage(err)));
  }

  async function onSaveEdit(event: FormEvent) {
    event.preventDefault();
    const price = parse(purchasePrice);
    const marketValue = parse(market);
    if (typeof price === "string") {
      setError(t(price as MessageKey));
      return;
    }
    if (typeof marketValue === "string") {
      setError(t(marketValue as MessageKey));
      return;
    }
    setBusy(true);
    try {
      const saved = await updateInventoryItem(current.id, {
        purchasePriceGrosze: price,
        purchaseDate: purchaseDate || null,
        purchaseSource: purchaseSource.trim() || null,
        conditionLabel: condition || null,
        marketValueGrosze: marketValue,
        locationId: locationId ? Number(locationId) : null,
        status,
        notes: notes.trim() || null,
        receivedFree,
      });
      setCurrent(saved);
      setEditing(false);
      setNotice(t("item.saved", { instance: saved.instanceNumber }));
      setError(null);
      onChanged?.(saved);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onFetchSkuPhoto() {
    setBusy(true);
    try {
      const n = await fetchCatalogPhotosForSkus([current.productSku]);
      const saved = await getInventoryItem(current.id);
      setCurrent(saved);
      await load();
      onChanged?.(saved);
      if (n < 1 && !saved.productImagePath) {
        setError(t("item.fetchPhotoNone", { sku: current.productSku }));
        setNotice(null);
        return;
      }
      setNotice(t("item.fetchPhotoOk", { sku: current.productSku }));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onAddPhoto() {
    const selected = await open({
      multiple: true,
      filters: [{ name: t("dialog.photos"), extensions: ["jpg", "jpeg", "png", "webp", "gif"] }],
    });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    setBusy(true);
    try {
      for (const path of paths) {
        await addInventoryPhoto(current.id, path);
      }
      await load();
      onChanged?.();
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onDeletePhoto(id: number) {
    const ok = await confirm({
      title: t("confirm.deletePhotoTitle"),
      message: t("confirm.deletePhotoMsg"),
      confirmLabel: t("common.delete"),
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await deleteInventoryPhoto(id);
      await load();
      onChanged?.();
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const conditionText = conditionDisplay(current.conditionLabel, t);

  return createPortal(
    <div
      className="confirm-root"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {dialog}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="item-detail-title"
        className="confirm-dialog item-detail-dialog"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="receipt-preview-product">
          <div className="flex items-start justify-between gap-3">
            <h3 id="item-detail-title" className="font-semibold tracking-tight">
              {current.instanceNumber || "—"}
            </h3>
            <button type="button" className="app-muted hover:underline" onClick={onClose}>
              {t("common.close")}
            </button>
          </div>
          <img
            className="receipt-preview-photo"
            alt=""
            src={
              skuImage
                ? `data:${skuImage.mimeType};base64,${skuImage.dataBase64}`
                : (fileSrc(current.productImagePath) ?? THUMB_PLACEHOLDER)
            }
          />
          <p className="text-lg font-semibold">{current.productName}</p>
          <p className="app-muted text-sm">
            {t("field.sku")}: <SkuLink sku={current.productSku} productType={current.productType} />
            {current.productSeries ? ` · ${current.productSeries}` : ""}
          </p>
        </div>

        <div className="receipt-preview-ask overflow-auto">
          {error ? <p className="app-error">{error}</p> : null}
          <StatusOk text={notice} onClose={() => setNotice(null)} />

          {editing ? (
            <form onSubmit={(event) => void onSaveEdit(event)} className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm">
                <span className="app-muted">{t("field.instance")}</span>
                <input className="app-input" value={current.instanceNumber || "—"} disabled />
                <span className="app-muted text-xs">{t("item.instanceLocked")}</span>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="app-muted">{t("field.acquisition")}</span>
                <input
                  className="app-input"
                  maxLength={MONEY_INPUT_MAX_LEN}
                  value={purchasePrice}
                  onChange={(e) => setPurchasePrice(limitMoneyDraft(e.target.value))}
                />
              </label>
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input
                  type="checkbox"
                  checked={receivedFree}
                  onChange={(e) => setReceivedFree(e.target.checked)}
                />
                {t("field.receivedFree")}
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="app-muted">{t("field.purchaseDate")}</span>
                <input className="app-input" type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="app-muted">{t("field.source")}</span>
                <input className="app-input" value={purchaseSource} onChange={(e) => setPurchaseSource(e.target.value)} />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="app-muted">{t("field.condition")}</span>
                <ConditionSelect
                  value={condition}
                  onChange={setCondition}
                  allowEmpty
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="app-muted">{t("field.valuation")}</span>
                <input
                  className="app-input"
                  maxLength={MONEY_INPUT_MAX_LEN}
                  value={market}
                  onChange={(e) => setMarket(limitMoneyDraft(e.target.value))}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="app-muted">{t("field.warehouse")}</span>
                <select className="app-input" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                  <option value="">—</option>
                  {locations.map((location) => (
                    <option key={location.id} value={location.id}>
                      {locationLabel(location)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="app-muted">{t("field.status")}</span>
                <select
                  className="app-input"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as InventoryStatus)}
                >
                  <option value="IN_STOCK">{t("status.inStock")}</option>
                  <option value="RESERVED">{t("status.reserved")}</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm sm:col-span-2">
                <span className="app-muted">{t("field.notes")}</span>
                <textarea className="app-input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </label>
              <div className="flex gap-2 sm:col-span-2">
                <button type="submit" className="app-btn app-btn-primary" disabled={busy}>
                  {t("common.save")}
                </button>
                <button type="button" className="app-btn app-btn-secondary" onClick={() => setEditing(false)}>
                  {t("common.cancel")}
                </button>
              </div>
            </form>
          ) : (
            <>
              <dl className="grid gap-2 text-sm sm:grid-cols-2">
                <Info label={t("field.status")} value={t(statusLabelKey(current.status))} />
                <Info label={t("field.warehouse")} value={current.locationName ?? "—"} />
                <Info
                  label={t("field.condition")}
                  value={conditionText}
                />
                {current.allocatedExtraGrosze > 0 ? (
                  <Info
                    label={t("field.itemPrice")}
                    value={format(current.purchasePriceGrosze - current.allocatedExtraGrosze)}
                  />
                ) : null}
                {current.allocatedExtraGrosze > 0 ? (
                  <Info label={t("field.delivery")} value={format(current.allocatedExtraGrosze)} />
                ) : null}
                <Info label={t("field.acquisition")} value={format(current.purchasePriceGrosze)} />
                {current.receivedFree ? (
                  <Info label={t("field.receivedFree")} value={t("common.yes")} />
                ) : null}
                <Info
                  label={t("field.purchaseDate")}
                  value={current.purchaseDate ? formatDate(current.purchaseDate) : "—"}
                />
                <Info label={t("field.valuation")} value={format(current.marketValueGrosze)} />
                <Info label={t("field.notes")} value={current.notes ?? "—"} />
              </dl>
              {current.status === "SOLD" ? (
                <p className="app-muted text-sm">{t("item.soldLocked")}</p>
              ) : current.status === "MISSING" ? (
                <p className="app-muted text-sm">{t("item.missingLocked")}</p>
              ) : (
                <button type="button" className="text-[var(--accent)] hover:underline" onClick={beginEdit}>
                  {t("common.edit")}
                </button>
              )}
            </>
          )}

          <ItemCodes
            instanceNumber={current.instanceNumber}
            sku={current.productSku}
            name={current.productName}
          />

          <PriceHistoryPanel productId={current.productId} productSku={current.productSku} />

          {allowPhotos ? (
            <section>
              <div className="mb-3 flex items-center justify-between gap-3">
                <h4 className="font-semibold tracking-tight">{t("field.photos")}</h4>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    className="text-[var(--accent)] hover:underline disabled:opacity-50"
                    disabled={busy}
                    onClick={() => void onFetchSkuPhoto()}
                  >
                    {t("item.fetchPhoto")}
                  </button>
                  <button
                    type="button"
                    className="text-[var(--accent)] hover:underline disabled:opacity-50"
                    disabled={busy}
                    onClick={() => void onAddPhoto()}
                  >
                    {t("common.add")}
                  </button>
                </div>
              </div>
              {(() => {
                const slides: Array<{ key: string; src: string; label: string }> = [];
                if (skuImage) {
                  slides.push({
                    key: "sku",
                    src: `data:${skuImage.mimeType};base64,${skuImage.dataBase64}`,
                    label: `SKU ${current.productSku}`,
                  });
                }
                for (const photo of photos) {
                  const preview = previews[photo.id];
                  if (!preview) continue;
                  slides.push({
                    key: `p${photo.id}`,
                    src: `data:${preview.mimeType};base64,${preview.dataBase64}`,
                    label: photo.fileName,
                  });
                }
                if (slides.length === 0) return null;
                const idx = previewIdx % slides.length;
                const slide = slides[idx]!;
                return (
                  <button
                    type="button"
                    className="mb-3 block w-full overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-left disabled:opacity-100"
                    disabled={slides.length < 2}
                    onClick={() => setPreviewIdx((n) => (n + 1) % slides.length)}
                    title={slides.length > 1 ? t("item.nextPhoto") : undefined}
                  >
                    <img
                      src={slide.src}
                      alt={slide.label}
                      className="h-40 w-full object-contain"
                    />
                    <span className="app-muted flex justify-between gap-2 px-2 py-1.5 text-xs">
                      <span className="truncate">{slide.label}</span>
                      {slides.length > 1 ? (
                        <span>
                          {idx + 1}/{slides.length}
                        </span>
                      ) : null}
                    </span>
                  </button>
                );
              })()}
              {loading ? (
                <p className="app-muted text-sm">{t("common.loading")}</p>
              ) : photos.length === 0 && !skuImage && !current.productImagePath ? (
                <p className="app-muted text-sm">{t("common.noPhotos")}</p>
              ) : photos.length === 0 ? null : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {photos.map((photo) => {
                    const preview = previews[photo.id];
                    return (
                      <figure
                        key={photo.id}
                        className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-2)]"
                      >
                        {preview ? (
                          <img
                            src={`data:${preview.mimeType};base64,${preview.dataBase64}`}
                            alt={photo.fileName}
                            className="h-36 w-full object-cover"
                          />
                        ) : (
                          <div className="app-muted flex h-36 items-center justify-center text-sm">
                            …
                          </div>
                        )}
                        <figcaption className="flex items-center justify-between gap-2 px-2 py-1.5 text-xs">
                          <span className="truncate">{photo.fileName}</span>
                          <button
                            type="button"
                            className="text-[var(--danger)] hover:underline disabled:opacity-50"
                            disabled={busy}
                            onClick={() => void onDeletePhoto(photo.id)}
                          >
                            {t("common.delete")}
                          </button>
                        </figcaption>
                      </figure>
                    );
                  })}
                </div>
              )}
            </section>
          ) : null}

          <section>
            <div className="mb-3 flex items-center justify-between gap-3">
              <h4 className="font-semibold tracking-tight">{t("item.purchaseDocs")}</h4>
              <button
                type="button"
                className="text-[var(--accent)] hover:underline disabled:opacity-50"
                disabled={busy}
                onClick={() => {
                  void (async () => {
                    const path = await open({ multiple: false });
                    if (!path || Array.isArray(path)) return;
                    setBusy(true);
                    try {
                      await addAccountingDoc({
                        docDate: current.purchaseDate ?? new Date().toISOString().slice(0, 10),
                        docType: "pz",
                        sourcePath: path,
                        purchaseId: current.purchaseId ?? null,
                        inventoryItemId: current.id,
                      });
                      await load();
                    } catch (err) {
                      setError(errorMessage(err));
                    } finally {
                      setBusy(false);
                    }
                  })();
                }}
              >
                {t("common.add")}
              </button>
            </div>
            {purchaseDocs.length === 0 ? (
              <p className="app-muted text-sm">{t("item.purchaseDocsEmpty")}</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {purchaseDocs.map((row) => (
                  <li key={row.id} className="flex items-center justify-between gap-2">
                    <span className="truncate">{row.originalName ?? row.filePath}</span>
                    <button
                      type="button"
                      className="text-[var(--danger)] hover:underline"
                      onClick={() => {
                        void deleteAccountingDoc(row.id)
                          .then(() => load())
                          .catch((err) => setError(errorMessage(err)));
                      }}
                    >
                      {t("common.delete")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h4 className="mb-3 font-semibold tracking-tight">{t("field.history")}</h4>
            {loading ? (
              <p className="app-muted text-sm">{t("common.loading")}</p>
            ) : movements.length === 0 ? (
              <p className="app-muted text-sm">{t("common.noMoves")}</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {movements.map((row) => (
                  <li
                    key={row.id}
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2"
                  >
                    <div className="flex justify-between gap-2">
                      <span className="font-medium">
                        {movementLabel(row.movementType, t)}
                      </span>
                      <span className="app-muted whitespace-nowrap">
                        {formatTimestamp(row.createdAt)}
                      </span>
                    </div>
                    <p className="app-muted mt-1">
                      {statusText(row.fromStatus, t)} → {statusText(row.toStatus, t)}
                      {row.fromLocationName || row.toLocationName
                        ? ` · ${row.fromLocationName ?? "—"} → ${row.toLocationName ?? "—"}`
                        : ""}
                    </p>
                    {row.note ? <p className="mt-1">{row.note}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="app-muted">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function movementLabel(
  type: string,
  t: (key: import("../../i18n").MessageKey) => string,
): string {
  const key = movementTypeLabelKey(type);
  return key ? t(key) : type;
}

function statusText(
  status: string | null,
  t: (key: import("../../i18n").MessageKey) => string,
): string {
  if (!status) return "—";
  const key = statusLabelKeyFromRaw(status);
  return key ? t(key) : status;
}

function formatTimestamp(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(value);
  if (!match) return value;
  return `${match[3]}.${match[2]}.${match[1]} ${match[4]}:${match[5]}`;
}
