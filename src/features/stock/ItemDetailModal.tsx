import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useConfirm } from "../../components/ConfirmDialog";
import { SkuLink } from "../../components/SkuLink";
import { PurchaseDocMark } from "../../components/PurchaseDocMark";
import { FilePreview, type FilePreviewData } from "../../components/FilePreview";
import { StatusOk } from "../../components/StatusOk";
import { type MessageKey, useI18n } from "../../i18n";
import { errorMessage } from "../../lib/api";
import { ConditionSelect } from "../../components/ConditionSelect";
import { conditionDisplay, formatCondition, parseCondition } from "../../lib/condition";
import { formatDate, halfYearPassed, vatFreeSaleDate } from "../../lib/date";
import {
  addInventoryPhoto,
  deleteInventoryPhoto,
  getInventoryItem,
  getInventoryPhoto,
  listInventory,
  listInventoryPhotos,
  readCatalogImage,
  setInventoryDisplayPhoto,
  updateInventoryItem,
  type CatalogImage,
} from "../../lib/inventoryApi";
import { getPurchase } from "../../lib/purchasesApi";
import {
  fetchCatalogPhotosForSkus,
  lookupCatalogPriceGuides,
  lookupSetContents,
  type CatalogPriceSource,
} from "../../lib/settingsApi";
import {
  lookupBricklinkStockPrice,
  lookupBricklinkSupersets,
  type BricklinkStockPrice,
  type BricklinkSuperset,
} from "../../lib/bricklinkApi";
import { createReceipt } from "../../lib/receiptsApi";
import { notifyDataChanged } from "../../lib/dataEvents";
import {
  addAccountingDoc,
  deleteAccountingDoc,
  listAccountingDocs,
  readAccountingDoc,
  type AccountingDocRow,
} from "../../lib/accountingApi";
import { fileSrc } from "../../lib/fileSrc";
import { THUMB_PLACEHOLDER } from "../../lib/thumbPlaceholder";
import { MONEY_INPUT_MAX_LEN, limitMoneyDraft } from "../../lib/money";
import { locationLabel } from "../../lib/locationLabel";
import { listLocations } from "../../lib/locationsApi";
import { listProducts, updateProduct } from "../../lib/productsApi";
import { customProductTypeName, productTypeLabelKey } from "../../types/product";
import { useMoney } from "../../lib/CurrencyProvider";
import type { Location } from "../../types/location";
import { ItemCodes } from "../../components/ItemCodes";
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
  const [fromSetSku, setFromSetSku] = useState<string | null>(null);
  const [fromSetQty, setFromSetQty] = useState<number | null>(null);
  const [fromReceipt, setFromReceipt] = useState<string | null>(null);
  const [previewIdx, setPreviewIdx] = useState(0);
  const [filePreview, setFilePreview] = useState<FilePreviewData | null>(null);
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
  const [productName, setProductName] = useState("");
  const [receivedFree, setReceivedFree] = useState(false);
  const [photosOpen, setPhotosOpen] = useState(false);
  const [docsOpen, setDocsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [wantFigs, setWantFigs] = useState(true);
  const [wantBoxes, setWantBoxes] = useState(true);
  const [wantInstructions, setWantInstructions] = useState(true);
  const [guidesOpen, setGuidesOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [guides, setGuides] = useState<CatalogPriceSource[] | null>(null);
  const [guidesBusy, setGuidesBusy] = useState(false);
  const [stockGuide, setStockGuide] = useState<BricklinkStockPrice | null>(null);
  const [stockBusy, setStockBusy] = useState(false);
  const [supersetsOpen, setSupersetsOpen] = useState(false);
  const [supersets, setSupersets] = useState<BricklinkSuperset[] | null>(null);
  const [supersetsBusy, setSupersetsBusy] = useState(false);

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
      const purchase =
        item.purchaseId != null ? await getPurchase(item.purchaseId).catch(() => null) : null;
      const sourceNote = (item.notes ?? purchase?.purchase.notes ?? "").trim();
      const setSku = sourceNote.match(/^Z zestawu\s+(.+)$/i)?.[1]?.trim() ?? null;
      setFromSetSku(setSku);
      if (setSku) {
        const siblings = await listInventory({ query: item.productSku, status: "IN_STOCK" });
        setFromSetQty(
          siblings.filter((row) => {
            if (row.productSku.toLowerCase() !== item.productSku.toLowerCase()) return false;
            if (item.purchaseId != null && row.purchaseId === item.purchaseId) return true;
            return (row.notes ?? "").trim() === sourceNote;
          }).length,
        );
      } else {
        setFromSetQty(null);
      }
      if (item.purchaseId != null) {
        setFromReceipt(
          purchase
            ? purchase.purchase.orderNumber?.trim() || String(purchase.purchase.id)
            : String(item.purchaseId),
        );
      } else {
        setFromReceipt(null);
      }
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
  }, [item.id, item.purchaseId, item.notes, item.productSku]);

  useEffect(() => {
    setCurrent(item);
    setEditing(false);
    setNotice(null);
    setPhotosOpen(false);
    setDocsOpen(false);
    setHistoryOpen(false);
    setMoreOpen(false);
    setSupersetsOpen(false);
    setSupersets(null);
    setStockGuide(null);
  }, [item]);

  useEffect(() => {
    let alive = true;
    setGuides(null);
    setGuidesBusy(true);
    lookupCatalogPriceGuides(current.productSku, current.productType, current.conditionLabel)
      .then((data) => {
        if (!alive) return;
        setGuides(data.sources);
      })
      .catch(() => {
        if (!alive) return;
        setGuides([]);
      })
      .finally(() => {
        if (alive) setGuidesBusy(false);
      });
    return () => {
      alive = false;
    };
  }, [current.productSku, current.productType, current.conditionLabel]);

  useEffect(() => {
    if (!guidesOpen) return;
    let alive = true;
    setStockBusy(true);
    lookupBricklinkStockPrice(current.productSku, current.productType, current.conditionLabel)
      .then((data) => {
        if (!alive) return;
        setStockGuide(data);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setStockGuide(null);
        setError(errorMessage(err));
      })
      .finally(() => {
        if (alive) setStockBusy(false);
      });
    return () => {
      alive = false;
    };
  }, [guidesOpen, current.productSku, current.productType, current.conditionLabel]);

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
    setMarket(current.marketValueGrosze > 0 ? format(current.marketValueGrosze) : "");
    setLocationId(current.locationId ? String(current.locationId) : "");
    setStatus(current.status === "RESERVED" ? "RESERVED" : "IN_STOCK");
    setNotes(current.notes ?? "");
    setProductName(current.productName);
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
    const marketValue = market.trim() ? parse(market) : 0;
    if (typeof price === "string") {
      setError(t(price as MessageKey));
      return;
    }
    if (typeof marketValue === "string") {
      setError(t(marketValue as MessageKey));
      return;
    }
    const nextName = productName.trim();
    if (!nextName) {
      setError(t("err.nameRequired"));
      return;
    }
    setBusy(true);
    try {
      if (nextName !== current.productName) {
        const products = await listProducts({ query: current.productSku });
        const product = products.find((row) => row.id === current.productId);
        if (!product) {
          throw new Error("Nie znaleziono produktu");
        }
        await updateProduct(product.id, {
          sku: product.sku,
          name: nextName,
          productType: product.productType,
          series: product.series,
          releaseYear: product.releaseYear,
          pieceCount: product.pieceCount,
          imagePath: product.imagePath,
          description: product.description,
          notes: product.notes,
          wanted: product.wanted,
          wantedPriceGrosze: product.wantedPriceGrosze,
          wantedQty: product.wantedQty,
        });
      }
      await updateInventoryItem(current.id, {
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
      const saved = await getInventoryItem(current.id);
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
      setPhotosOpen(true);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onFetchSetContents() {
    if (current.productType !== "SET" || current.status !== "IN_STOCK") return;
    if (!wantFigs && !wantBoxes && !wantInstructions) {
      setError(t("item.fetchSetPartsPick"));
      return;
    }
    if (current.locationId == null) {
      setError(t("err.noWarehouseMenu"));
      return;
    }
    setBusy(true);
    try {
      const note = `Z zestawu ${current.productSku}`;
      const contents = (await lookupSetContents(current.productSku)).filter((row) => {
        if (row.productType === "FIGURE") return wantFigs;
        if (row.productType === "BOX") return wantBoxes;
        if (row.productType === "INSTRUCTION") return wantInstructions;
        return false;
      });
      const lines = [];
      for (const row of contents) {
        const existing = await listInventory({ query: row.sku, status: "IN_STOCK" });
        if (existing.some((item) => (item.notes ?? "").includes(note) && item.productSku === row.sku && item.productType === row.productType)) {
          continue;
        }
        lines.push({
          sku: row.sku,
          name: row.name,
          productType: row.productType,
          quantity: row.quantity,
          unitCostGrosze: 0,
          conditionLabel: current.conditionLabel,
          description: row.rebrickableSku ?? null,
        });
      }
      let added = 0;
      if (lines.length > 0) {
        const created = await createReceipt({
          quantity: 1,
          unitCostGrosze: 0,
          locationId: current.locationId,
          purchaseDate: current.purchaseDate ?? new Date().toISOString().slice(0, 10),
          vendor: current.purchaseSource,
          notes: note,
          conditionLabel: current.conditionLabel,
          receivedFree: true,
          lines,
        });
        added = created.items.length;
      }
      if (added === 0) {
        setNotice(t("item.fetchSetPartsNone", { sku: current.productSku }));
      } else {
        setNotice(t("item.fetchSetPartsOk", { count: added, sku: current.productSku }));
      }
      setError(null);
      notifyDataChanged();
      onChanged?.();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onChoosePhoto(photoId: number | null) {
    setBusy(true);
    try {
      const saved = await setInventoryDisplayPhoto(current.id, photoId);
      setCurrent(saved);
      onChanged?.(saved);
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
      const saved = await getInventoryItem(current.id);
      setCurrent(saved);
      await load();
      onChanged?.(saved);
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
      {filePreview ? <FilePreview file={filePreview} onClose={() => setFilePreview(null)} /> : null}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="item-detail-title"
        className="confirm-dialog item-detail-dialog"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="item-detail-head">
          <h3 id="item-detail-title" className="font-semibold tracking-tight">
            {current.instanceNumber || "—"}
            <PurchaseDocMark show={purchaseDocs.length > 0} />
          </h3>
          <button
            type="button"
            className="app-ok-close"
            aria-label={t("common.close")}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="item-detail-body">
        <div className="item-detail-visual">
          <button
            type="button"
            className="item-detail-photo-btn"
            title={t("docs.preview")}
            onClick={() => {
              const chosen =
                current.displayPhotoId != null ? previews[current.displayPhotoId] : null;
              if (chosen) {
                setFilePreview({
                  fileName: chosen.fileName,
                  mimeType: chosen.mimeType,
                  dataBase64: chosen.dataBase64,
                });
                return;
              }
              if (skuImage) {
                setFilePreview({
                  fileName: `${current.productSku}`,
                  mimeType: skuImage.mimeType,
                  dataBase64: skuImage.dataBase64,
                });
                return;
              }
              const first = photos[0] ? previews[photos[0].id] : null;
              if (first) {
                setFilePreview({
                  fileName: first.fileName,
                  mimeType: first.mimeType,
                  dataBase64: first.dataBase64,
                });
              }
            }}
          >
            <img
              className="item-detail-photo"
              alt=""
              src={(() => {
                const chosen =
                  current.displayPhotoId != null ? previews[current.displayPhotoId] : null;
                if (chosen) return `data:${chosen.mimeType};base64,${chosen.dataBase64}`;
                if (skuImage) return `data:${skuImage.mimeType};base64,${skuImage.dataBase64}`;
                const catalogFile = fileSrc(current.productImagePath);
                if (catalogFile) return catalogFile;
                const first = photos[0] ? previews[photos[0].id] : null;
                if (first) return `data:${first.mimeType};base64,${first.dataBase64}`;
                return THUMB_PLACEHOLDER;
              })()}
              onError={(event) => {
                const first = photos[0] ? previews[photos[0].id] : null;
                const next = first
                  ? `data:${first.mimeType};base64,${first.dataBase64}`
                  : THUMB_PLACEHOLDER;
                if (event.currentTarget.src !== next) event.currentTarget.src = next;
              }}
            />
          </button>
          {(() => {
            const catalogSrc = skuImage
              ? `data:${skuImage.mimeType};base64,${skuImage.dataBase64}`
              : fileSrc(current.productImagePath);
            const picks = photos.filter((photo) => previews[photo.id]);
            if (!catalogSrc && picks.length < 2) return null;
            if (catalogSrc && picks.length === 0) return null;
            const catalogOn = current.displayPhotoId == null;
            return (
              <div className="item-detail-photo-picks">
                {catalogSrc ? (
                  <button
                    type="button"
                    className="item-detail-photo-pick"
                    aria-pressed={catalogOn}
                    aria-label={t("item.skuPhoto")}
                    title={t("item.showPhoto")}
                    disabled={busy}
                    onClick={() => void onChoosePhoto(null)}
                  >
                    <img src={catalogSrc} alt="" />
                  </button>
                ) : null}
                {picks.map((photo) => {
                  const preview = previews[photo.id]!;
                  return (
                    <button
                      key={photo.id}
                      type="button"
                      className="item-detail-photo-pick"
                      aria-pressed={current.displayPhotoId === photo.id}
                      aria-label={photo.fileName}
                      title={t("item.showPhoto")}
                      disabled={busy}
                      onClick={() => void onChoosePhoto(photo.id)}
                    >
                      <img
                        src={`data:${preview.mimeType};base64,${preview.dataBase64}`}
                        alt=""
                      />
                    </button>
                  );
                })}
              </div>
            );
          })()}
          <ItemCodes
            instanceNumber={current.instanceNumber}
            sku={current.productSku}
            name={current.productName}
          />
          <FoldSection
            title={t("field.notes")}
            open={notesOpen}
            onToggle={() => setNotesOpen((value) => !value)}
          >
            <p className="text-sm">{current.notes?.trim() ? current.notes : "—"}</p>
          </FoldSection>
        </div>

        <div className="item-detail-data">
          <StatusOk tone="error" text={error} onClose={() => setError(null)} />
          <StatusOk text={notice} onClose={() => setNotice(null)} />
          <div className="flex items-center gap-2">
            <p className="text-lg font-semibold">{current.productName}</p>
            {!editing && current.status !== "SOLD" && current.status !== "MISSING" ? (
              <button
                type="button"
                className="app-icon-btn"
                aria-label={t("common.edit")}
                title={t("common.edit")}
                onClick={beginEdit}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M4 16.8V20h3.2L18.4 8.8 15.2 5.6 4 16.8z"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M13.6 7.2l3.2 3.2"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            ) : null}
          </div>
          <p className="app-muted text-sm">
            {t("field.sku")}: <SkuLink sku={current.productSku} productType={current.productType} />
            {` · ${productTypeText(current.productType, t)}`}
            {current.productSeries ? ` · ${current.productSeries}` : ""}
            {current.productReleaseYear ? ` · ${current.productReleaseYear}` : ""}
            {current.productPieceCount != null ? ` · ${current.productPieceCount}` : ""}
          </p>

          {editing ? (
            <form onSubmit={(event) => void onSaveEdit(event)} className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm sm:col-span-2">
                <span className="app-muted">{t("field.name")}</span>
                <input
                  className="app-input"
                  value={productName}
                  maxLength={200}
                  onChange={(e) => setProductName(e.target.value)}
                />
              </label>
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
              <dl className="grid gap-3 text-sm">
                <div className="item-detail-meta-row">
                  <Info label={t("field.status")} value={t(statusLabelKey(current.status))} />
                  <Info label={t("field.warehouse")} value={current.locationName ?? "—"} />
                  <Info label={t("field.condition")} value={conditionText} />
                </div>
                <div className="item-detail-meta-row">
                  <Info
                    label={t("field.itemPrice")}
                    value={format(current.purchasePriceGrosze - current.allocatedExtraGrosze)}
                  />
                  <Info label={t("field.delivery")} value={format(current.allocatedExtraGrosze)} />
                  <Info label={t("field.acquisition")} value={format(current.purchasePriceGrosze)} />
                </div>
                <div className="item-detail-meta-row is-2">
                  <Info
                    label={t("field.purchaseDate")}
                    value={current.purchaseDate ? formatDate(current.purchaseDate) : "—"}
                  />
                  <Info
                    label={t("item.vatFreeSale")}
                    value={
                      current.purchaseDate ? formatDate(vatFreeSaleDate(current.purchaseDate)) : "—"
                    }
                    valueClassName={
                      current.purchaseDate
                        ? halfYearPassed(current.purchaseDate)
                          ? "text-[var(--ok)]"
                          : "text-[var(--danger)]"
                        : undefined
                    }
                  />
                </div>
                {current.receivedFree ? (
                  <Info label={t("field.receivedFree")} value={t("common.yes")} />
                ) : null}
                {current.productType === "FIGURE" && fromSetSku ? (
                  <Info label={t("item.fromSet")} value={fromSetSku} />
                ) : null}
                {current.productType === "FIGURE" && fromSetQty != null ? (
                  <Info label={t("item.setQty")} value={String(fromSetQty)} />
                ) : null}
                {current.productType === "FIGURE" && fromReceipt ? (
                  <Info label={t("item.fromReceipt")} value={fromReceipt} />
                ) : null}
                {current.productType === "FIGURE" && current.blValueGrosze != null ? (
                  <Info label={t("reports.priceBl")} value={format(current.blValueGrosze)} />
                ) : null}
                {current.productType === "FIGURE" && current.boValueGrosze != null ? (
                  <Info label={t("reports.priceBo")} value={format(current.boValueGrosze)} />
                ) : null}
              </dl>
              {current.status === "SOLD" ? (
                <p className="app-muted text-sm">{t("item.soldLocked")}</p>
              ) : current.status === "MISSING" ? (
                <p className="app-muted text-sm">{t("item.missingLocked")}</p>
              ) : null}
            </>
          )}

          <FoldSection
            title={t("receipts.priceGuides")}
            open={guidesOpen}
            onToggle={() => setGuidesOpen((value) => !value)}
          >
            <div className="item-detail-guides">
              {guidesBusy ? (
                <p className="app-muted text-sm">{t("receipts.priceGuideLoading")}</p>
              ) : !guides || guides.length === 0 ? (
                <p className="app-muted text-sm">{t("receipts.priceGuideNone")}</p>
              ) : (
                guides.map((source) => {
                  const sourceName =
                    source.source === "brickowl"
                      ? t("receipts.priceGuideSourceBo")
                      : t("receipts.priceGuideSourceBl");
                  const values = [source.minGrosze, source.avgGrosze, source.maxGrosze].filter(
                    (value): value is number => value != null && value > 0,
                  );
                  return (
                    <div key={source.source} className="item-detail-guide-row">
                      <p className="font-medium">{sourceName}</p>
                      {values.length > 0 ? <GuideChart values={values} /> : <span className="app-muted">—</span>}
                      <p className="text-sm">
                        {!source.connected ? (
                          t("receipts.priceGuideMissingAccount", { source: sourceName })
                        ) : values.length === 0 ? (
                          t("receipts.priceGuideNone")
                        ) : (
                          <>
                            {t("receipts.priceGuideMin")}{" "}
                            {source.minGrosze != null ? format(source.minGrosze) : "—"}
                            {" · "}
                            {t("receipts.priceGuideMax")}{" "}
                            {source.maxGrosze != null ? format(source.maxGrosze) : "—"}
                            {" · "}
                            {t("receipts.priceGuideAvg")}{" "}
                            {source.avgGrosze != null ? format(source.avgGrosze) : "—"}
                          </>
                        )}
                      </p>
                    </div>
                  );
                })
              )}
              {stockBusy ? (
                <p className="app-muted text-sm">{t("receipts.priceGuideLoading")}</p>
              ) : stockGuide ? (
                <div className="item-detail-guide-row">
                  <p className="font-medium">{t("bl.stockGuide")}</p>
                  <p className="text-sm">
                    {t("receipts.priceGuideMin")}{" "}
                    {stockGuide.minGrosze != null ? format(stockGuide.minGrosze) : "—"}
                    {" · "}
                    {t("receipts.priceGuideMax")}{" "}
                    {stockGuide.maxGrosze != null ? format(stockGuide.maxGrosze) : "—"}
                    {" · "}
                    {t("receipts.priceGuideAvg")}{" "}
                    {stockGuide.avgGrosze != null ? format(stockGuide.avgGrosze) : "—"}
                  </p>
                </div>
              ) : null}
            </div>
          </FoldSection>

          {current.productType === "PART" || current.productType === "FIGURE" ? (
            <FoldSection
              title={t("bl.supersets")}
              open={supersetsOpen}
              onToggle={() => setSupersetsOpen((value) => !value)}
            >
              <button
                type="button"
                className="app-btn app-btn-secondary self-start"
                disabled={supersetsBusy}
                onClick={() => {
                  setSupersetsBusy(true);
                  lookupBricklinkSupersets(current.productSku, current.productType)
                    .then(setSupersets)
                    .catch((err: unknown) => setError(errorMessage(err)))
                    .finally(() => setSupersetsBusy(false));
                }}
              >
                {t("bl.loadSupersets")}
              </button>
              {supersetsBusy ? (
                <p className="app-muted text-sm">{t("receipts.priceGuideLoading")}</p>
              ) : supersets && supersets.length === 0 ? (
                <p className="app-muted text-sm">{t("bl.noSupersets")}</p>
              ) : supersets ? (
                <ul className="mt-2 text-sm">
                  {supersets.map((row) => (
                    <li key={`${row.productType}-${row.sku}`}>
                      {row.sku} · {row.name} · {row.quantity}
                    </li>
                  ))}
                </ul>
              ) : null}
            </FoldSection>
          ) : null}

          {allowPhotos ? (
            <FoldSection
              title={t("field.photos")}
              open={photosOpen}
              onToggle={() => setPhotosOpen((value) => !value)}
            >
              <div className="mb-3 flex flex-wrap gap-3">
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
                          <button
                            type="button"
                            className="block w-full"
                            title={t("docs.preview")}
                            onClick={() =>
                              setFilePreview({
                                fileName: photo.fileName,
                                mimeType: preview.mimeType,
                                dataBase64: preview.dataBase64,
                              })
                            }
                          >
                            <img
                              src={`data:${preview.mimeType};base64,${preview.dataBase64}`}
                              alt={photo.fileName}
                              className="h-36 w-full object-cover"
                            />
                          </button>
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
            </FoldSection>
          ) : null}

          <FoldSection
            title={t("item.purchaseDocs")}
            open={docsOpen}
            onToggle={() => setDocsOpen((value) => !value)}
          >
            <div className="mb-3 flex items-center justify-end gap-3">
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
                      setDocsOpen(true);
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
                      className="text-[var(--accent)] hover:underline"
                      onClick={() => {
                        void readAccountingDoc(row.id)
                          .then(setFilePreview)
                          .catch((err) => setError(errorMessage(err)));
                      }}
                    >
                      {t("docs.preview")}
                    </button>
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
          </FoldSection>

          <FoldSection
            title={t("field.history")}
            open={historyOpen}
            onToggle={() => setHistoryOpen((value) => !value)}
          >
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
          </FoldSection>

          {current.productType === "SET" && current.status === "IN_STOCK" ? (
            <FoldSection
              title={t("item.more")}
              open={moreOpen}
              onToggle={() => setMoreOpen((value) => !value)}
            >
              <div className="flex flex-col gap-2 text-sm">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={wantFigs} onChange={(event) => setWantFigs(event.target.checked)} />
                  {t("item.fetchMinifigs")}
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={wantBoxes} onChange={(event) => setWantBoxes(event.target.checked)} />
                  {t("item.fetchBoxes")}
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={wantInstructions}
                    onChange={(event) => setWantInstructions(event.target.checked)}
                  />
                  {t("item.fetchInstructions")}
                </label>
                <button
                  type="button"
                  className="app-btn app-btn-secondary self-start"
                  disabled={busy}
                  onClick={() => void onFetchSetContents()}
                >
                  {t("item.fetchSetParts")}
                </button>
              </div>
            </FoldSection>
          ) : null}
        </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function productTypeText(
  type: string,
  t: (key: MessageKey) => string,
): string {
  const key = productTypeLabelKey(type);
  if (key) return t(key);
  return customProductTypeName(type) ?? type;
}

function FoldSection({
  title,
  open,
  onToggle,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  children: import("react").ReactNode;
}) {
  return (
    <section className="item-detail-fold">
      <button
        type="button"
        className={`app-disclosure${open ? " is-open" : ""}`}
        aria-expanded={open}
        onClick={onToggle}
      >
        <span className="app-disclosure-title">{title}</span>
        <span className={`app-disclosure-chevron${open ? " is-open" : ""}`} aria-hidden>
          ▸
        </span>
      </button>
      {open ? <div className="item-detail-fold-body">{children}</div> : null}
    </section>
  );
}

function GuideChart({ values }: { values: number[] }) {
  const width = 160;
  const height = 48;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(max - min, 1);
  const coords = values.map((value, index) => {
    const x = values.length === 1 ? width / 2 : (index / (values.length - 1)) * (width - 8) + 4;
    const y = height - 6 - ((value - min) / span) * (height - 12);
    return `${x},${y}`;
  });
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="item-detail-guide-chart" role="img">
      {coords.length > 1 ? (
        <polyline fill="none" stroke="currentColor" strokeWidth="2" points={coords.join(" ")} />
      ) : (
        <circle cx={width / 2} cy={height / 2} r="3" fill="currentColor" />
      )}
    </svg>
  );
}

function Info({
  label,
  value,
  valueClassName,
}: {
  label: string;
  value: string;
  valueClassName?: string;
}) {
  return (
    <div>
      <dt className="app-muted">{label}</dt>
      <dd className={valueClassName}>{value}</dd>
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
