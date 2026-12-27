import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { SortTh, useClientSort } from "../../components/SortTh";
import { BusyOverlay } from "../../components/BusyOverlay";
import { StatusOk } from "../../components/StatusOk";
import { ConditionSelect } from "../../components/ConditionSelect";
import { InfoHover } from "../../components/InfoHover";
import { ProductTypeSelect } from "../../components/ProductTypeSelect";
import { SkuLink } from "../../components/SkuLink";
import { type MessageKey, useI18n } from "../../i18n";
import { errorMessage } from "../../lib/api";
import { notifyDataChanged, useDataReload } from "../../lib/dataEvents";
import { formatDate } from "../../lib/date";
import { addInventoryPhoto } from "../../lib/inventoryApi";
import { locationLabel } from "../../lib/locationLabel";
import { listLocations } from "../../lib/locationsApi";
import { useMoney } from "../../lib/CurrencyProvider";
import { allocateExtra, MONEY_INPUT_MAX_LEN, limitMoneyDraft } from "../../lib/money";
import { listProducts, markWanted } from "../../lib/productsApi";
import { loadUnwantOnStock } from "../../lib/wantedPrefs";
import { getPurchase, listPurchases, updatePurchaseMeta } from "../../lib/purchasesApi";
import { fillFromCatalog, skusMatch } from "../../lib/catalogLookup";
import { formatBusyEta } from "../../lib/apiProgress";
import { createReceipt, type ReceiptLine } from "../../lib/receiptsApi";
import { clearReceiptDraft, loadReceiptDraft, saveReceiptDraft } from "../../lib/receiptDraft";
import { printReceiptDocument, receiptDocumentHtml, type ReceiptPrintInput } from "./printReceipt";
import { csvImportDocumentBody, csvImportDocumentHtml, visibleCsvNotes } from "../../lib/csvImportDoc";
import { printHtmlDocument } from "../../lib/printDoc";
import { catalogSrc } from "../../lib/catalogSrc";
import { conditionDisplay } from "../../lib/condition";
import { PaperPreview } from "../../components/PaperPreview";
import { lookupSetMinifigs } from "../../lib/settingsApi";
import type { Location } from "../../types/location";
import type { Product } from "../../types/product";
import type { PurchaseDetail, PurchaseSummary } from "../../types/purchase";

type ExtraLine = {
  sku: string;
  name: string;
  productType: string;
  series: string;
  quantity: number;
  unitCosts: number[];
  conditionLabel: string;
  imagePath: string | null;
  photoPaths: string[];
  addMinifigs: boolean;
};

function todayIso(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function ReceiptPage({ active = true }: { active?: boolean }) {
  const { t } = useI18n();
  const { format, parse } = useMoney();
  const [locations, setLocations] = useState<Location[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [receipts, setReceipts] = useState<PurchaseSummary[]>([]);
  const receiptSort = useClientSort<PurchaseSummary>();
  const [detail, setDetail] = useState<PurchaseDetail | null>(null);
  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const [productType, setProductType] = useState("SET");
  const [series, setSeries] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [unitCost, setUnitCost] = useState("");
  const [pieceCosts, setPieceCosts] = useState<string[]>([""]);
  const [shippingCost, setShippingCost] = useState("");
  const [locationId, setLocationId] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(todayIso);
  const [vendor, setVendor] = useState("");
  const [notes, setNotes] = useState("");
  const [conditionLabel, setConditionLabel] = useState("New");
  const [photoPaths, setPhotoPaths] = useState<string[]>([]);
  const [catalogImagePath, setCatalogImagePath] = useState<string | null>(null);
  const [addMinifigs, setAddMinifigs] = useState(false);
  const [receivedFree, setReceivedFree] = useState(false);
  const [extraLines, setExtraLines] = useState<ExtraLine[]>([]);
  const [matchedSku, setMatchedSku] = useState<Product | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  useEffect(() => {
    if (!active) setFormOpen(false);
  }, [active]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [apiBusy, setApiBusy] = useState<string | null>(null);
  const apiBusyStarted = useRef<number | null>(null);
  const [apiBusyNow, setApiBusyNow] = useState(() => Date.now());
  const draftReady = useRef(false);

  useEffect(() => {
    if (!apiBusy) {
      apiBusyStarted.current = null;
      return;
    }
    if (apiBusyStarted.current == null) apiBusyStarted.current = Date.now();
    const tick = window.setInterval(() => setApiBusyNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [apiBusy]);

  useEffect(() => {
    void loadReceiptDraft()
      .then((draft) => {
        if (!draft) return;
        setSku(draft.sku);
        setName(draft.name);
        setProductType(draft.productType);
        setSeries(draft.series);
        setQuantity(draft.quantity);
        setUnitCost(draft.unitCost);
        setPieceCosts(draft.pieceCosts);
        setShippingCost(draft.shippingCost);
        setLocationId(draft.locationId);
        setPurchaseDate(draft.purchaseDate);
        setVendor(draft.vendor);
        setNotes(draft.notes);
        setConditionLabel(draft.conditionLabel);
        setPhotoPaths(draft.photoPaths);
        setCatalogImagePath(draft.catalogImagePath);
        setAddMinifigs(draft.addMinifigs);
        setExtraLines(draft.extraLines);
        setFormOpen(true);
      })
      .finally(() => {
        draftReady.current = true;
      });
  }, []);

  useEffect(() => {
    if (!draftReady.current || editingId != null) return;
    if (!sku.trim() && extraLines.length === 0 && !vendor.trim() && !notes.trim()) return;
    void saveReceiptDraft({
      sku,
      name,
      productType,
      series,
      quantity,
      unitCost,
      pieceCosts,
      shippingCost,
      locationId,
      purchaseDate,
      vendor,
      notes,
      conditionLabel,
      photoPaths,
      catalogImagePath,
      addMinifigs,
      extraLines,
    });
  }, [
    sku,
    name,
    productType,
    series,
    quantity,
    unitCost,
    pieceCosts,
    shippingCost,
    locationId,
    purchaseDate,
    vendor,
    notes,
    conditionLabel,
    photoPaths,
    catalogImagePath,
    addMinifigs,
    extraLines,
    editingId,
  ]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [locationRows, productRows, purchaseRows] = await Promise.all([
        listLocations(),
        listProducts({ sortBy: "sku", sortDir: "asc" }),
        listPurchases(100),
      ]);
      setLocations(locationRows);
      setProducts(productRows);
      setReceipts(purchaseRows);
      if (locationRows.length > 0) {
        setLocationId((current) => current || String(locationRows[0].id));
      }
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useDataReload(load);

  useEffect(() => {
    const trimmed = sku.trim().toLowerCase();
    if (!trimmed) {
      setMatchedSku(null);
      return;
    }
    const found =
      products.find((product) => product.sku.toLowerCase() === trimmed) ??
      products.find((product) => skusMatch(product.sku, trimmed)) ??
      null;
    setMatchedSku(found);
    if (found) {
      setName(found.name);
      setProductType(found.productType);
      setSeries(found.series ?? "");
      if (found.imagePath) setCatalogImagePath(found.imagePath);
    }
  }, [sku, products]);

  function resetForm() {
    setSku("");
    setName("");
    setProductType("SET");
    setSeries("");
    setQuantity("1");
    setUnitCost("");
    setPieceCosts([""]);
    setShippingCost("");
    setVendor("");
    setNotes("");
    setConditionLabel("New");
    setPhotoPaths([]);
    setCatalogImagePath(null);
    setAddMinifigs(false);
    setReceivedFree(false);
    setExtraLines([]);
    setMatchedSku(null);
    setPurchaseDate(todayIso());
    setEditingId(null);
  }

  async function onPickPhotos() {
    const selected = await open({
      multiple: true,
      filters: [{ name: t("dialog.photos"), extensions: ["jpg", "jpeg", "png", "webp", "gif"] }],
    });
    if (!selected) return;
    setPhotoPaths(Array.isArray(selected) ? selected : [selected]);
  }

  function captureCurrent(): ExtraLine | string {
    if (!sku.trim()) return "err.skuRequired";
    if (!matchedSku && !name.trim()) return "err.nameForNewSku";
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty <= 0) return "err.qtyPositive";
    if (qty > 9999) return "err.qtyMax";
    const priceFields = qty > 1 ? resizePieceCosts(pieceCosts, qty, unitCost) : [unitCost];
    const costs: number[] = [];
    for (let i = 0; i < qty; i += 1) {
      const parsed = parse(priceFields[i] ?? "");
      if (typeof parsed === "string") return parsed;
      costs.push(parsed);
    }
    return {
      sku: (matchedSku?.sku ?? sku).trim(),
      name: name.trim() || matchedSku?.name || sku.trim(),
      productType,
      series: series.trim(),
      quantity: qty,
      unitCosts: costs,
      conditionLabel,
      imagePath: catalogImagePath,
      photoPaths: [
        ...photoPaths,
        ...(catalogImagePath && !photoPaths.includes(catalogImagePath) ? [catalogImagePath] : []),
      ],
      addMinifigs: addMinifigs && productType === "SET",
    };
  }

  function clearItemFields() {
    setSku("");
    setName("");
    setProductType("SET");
    setSeries("");
    setQuantity("1");
    setUnitCost("");
    setPieceCosts([""]);
    setConditionLabel("New");
    setPhotoPaths([]);
    setCatalogImagePath(null);
    setAddMinifigs(false);
    setMatchedSku(null);
  }

  function onAddAnother() {
    const line = captureCurrent();
    if (typeof line === "string") {
      setError(t(line as MessageKey));
      return;
    }
    setExtraLines((rows) => [...rows, line]);
    clearItemFields();
    setError(null);
  }

  function toReceiptLine(line: ExtraLine): ReceiptLine {
    return {
      sku: line.sku,
      name: line.name,
      productType: line.productType,
      series: line.series || null,
      quantity: line.quantity,
      unitCostGrosze: line.unitCosts[0] ?? 0,
      unitCostsGrosze: line.unitCosts,
      conditionLabel: line.conditionLabel,
      imagePath: line.imagePath,
    };
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (editingId != null) {
      setSaving(true);
      try {
        const updated = await updatePurchaseMeta(editingId, {
          vendor: vendor.trim() || null,
          purchaseDate,
          notes: notes.trim() || null,
        });
        setDetail(updated);
        setMessage(
          t("msg.receiptUpdated", {
            order: receiptDocLabel(updated.purchase.orderNumber, updated.purchase.id),
          }),
        );
        resetForm();
        setFormOpen(false);
        await load();
        setError(null);
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setSaving(false);
      }
      return;
    }
    if (!sku.trim() && extraLines.length === 0) {
      setError(t("err.skuRequired"));
      return;
    }
    if (extraLines.length > 0) {
      const lines = [...extraLines];
      if (sku.trim()) {
        const current = captureCurrent();
        if (typeof current === "string") {
          setError(t(current as MessageKey));
          return;
        }
        lines.push(current);
      }
      const resolvedLocationId = locationId || (locations[0] ? String(locations[0].id) : "");
      if (!resolvedLocationId) {
        setError(t("err.noWarehouseMenu"));
        return;
      }
      const shipping = shippingCost.trim() ? parse(shippingCost) : 0;
      if (typeof shipping === "string") {
        setError(t(shipping as MessageKey));
        return;
      }
      if (shipping < 0) {
        setError(t("err.amountRange"));
        return;
      }
      setSaving(true);
      try {
        const created = await createReceipt({
          quantity: 1,
          unitCostGrosze: 0,
          extraCostsGrosze: shipping,
          locationId: Number(resolvedLocationId),
          purchaseDate,
          vendor: vendor.trim() || null,
          notes: notes.trim() || null,
          lines: lines.map(toReceiptLine),
          receivedFree,
        });
        let offset = 0;
        for (const line of lines) {
          const slice = created.items.slice(offset, offset + line.quantity);
          offset += line.quantity;
          for (const item of slice) {
            for (const path of line.photoPaths) {
              await addInventoryPhoto(item.inventoryItemId, path);
            }
          }
          if (loadUnwantOnStock() && slice[0]) {
            await markWanted(slice[0].productId, false);
          }
        }
        const warehouse =
          locations.find((location) => String(location.id) === resolvedLocationId)?.name ??
          "magazyn";
        setDetail(created);
        setMessage(
          t("msg.received", {
            count: created.items.length,
            warehouse,
            order: receiptDocLabel(created.purchase.orderNumber, created.purchase.id),
            skuNote: "",
          }),
        );
        resetForm();
        setFormOpen(false);
        void clearReceiptDraft();
        notifyDataChanged();
        setError(null);
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setSaving(false);
      }
      return;
    }
    if (!sku.trim()) {
      setError(t("err.skuRequired"));
      return;
    }
    if (!matchedSku && !name.trim()) {
      setError(t("err.nameForNewSku"));
      return;
    }

    const resolvedLocationId = locationId || (locations[0] ? String(locations[0].id) : "");
    if (!resolvedLocationId) {
      setError(t("err.noWarehouseMenu"));
      return;
    }
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty <= 0) {
      setError(t("err.qtyPositive"));
      return;
    }
    if (qty > 9999) {
      setError(t("err.qtyMax"));
      return;
    }
    const costs: number[] = [];
    const priceFields = qty > 1 ? resizePieceCosts(pieceCosts, qty, unitCost) : [unitCost];
    for (let i = 0; i < qty; i += 1) {
      const parsed = parse(priceFields[i] ?? "");
      if (typeof parsed === "string") {
        setError(t(parsed as MessageKey));
        return;
      }
      costs.push(parsed);
    }
    const cost = costs[0] ?? 0;
    const shipping = shippingCost.trim() ? parse(shippingCost) : 0;
    if (typeof shipping === "string") {
      setError(t(shipping as MessageKey));
      return;
    }
    if (shipping < 0) {
      setError(t("err.amountRange"));
      return;
    }

    setSaving(true);
    try {
      let minifigs: Awaited<ReturnType<typeof lookupSetMinifigs>> = [];
      if (addMinifigs && productType === "SET") {
        setApiBusy(t("settings.krMinifigsBusy"));
        minifigs = await lookupSetMinifigs(sku.trim());
        setApiBusy(null);
      }
      const created = await createReceipt({
        sku: (matchedSku?.sku ?? sku).trim(),
        name: name.trim() || matchedSku?.name || sku.trim(),
        productType,
        series: series.trim() || null,
        quantity: qty,
        unitCostGrosze: cost,
        unitCostsGrosze: costs,
        extraCostsGrosze: shipping,
        locationId: Number(resolvedLocationId),
        purchaseDate,
        vendor: vendor.trim() || null,
        notes: notes.trim() || null,
        conditionLabel,
        imagePath: catalogImagePath,
        receivedFree,
      });
      const photos = [
        ...photoPaths,
        ...(catalogImagePath && !photoPaths.includes(catalogImagePath)
          ? [catalogImagePath]
          : []),
      ];
      for (const item of created.items) {
        for (const path of photos) {
          await addInventoryPhoto(item.inventoryItemId, path);
        }
      }
      if (loadUnwantOnStock() && created.items[0]) {
        await markWanted(created.items[0].productId, false);
      }
      let figCount = 0;
      for (const fig of minifigs) {
        const figReceipt = await createReceipt({
          sku: fig.sku,
          name: fig.name,
          productType: "FIGURE",
          quantity: fig.quantity * qty,
          unitCostGrosze: 0,
          locationId: Number(resolvedLocationId),
          purchaseDate,
          vendor: vendor.trim() || null,
          notes: `Z zestawu ${sku.trim()}`,
          conditionLabel,
          description: fig.rebrickableSku ?? null,
          receivedFree: true,
        });
        figCount += figReceipt.items.length;
      }
      const warehouse =
        locations.find((location) => String(location.id) === resolvedLocationId)?.name ??
        "magazyn";
      const figNote =
        addMinifigs && productType === "SET"
          ? figCount > 0
            ? ` ${t("receipts.minifigsAdded", { count: figCount, sku: sku.trim() })}`
            : ` ${t("receipts.minifigsNone", { sku: sku.trim() })}`
          : "";
      setDetail(created);
      setMessage(
        t("msg.received", {
          count: created.items.length,
          warehouse,
          order: receiptDocLabel(created.purchase.orderNumber, created.purchase.id),
          skuNote: matchedSku ? t("msg.existingSku") : t("msg.newProduct"),
        }) + figNote,
      );
      resetForm();
      setFormOpen(false);
      void clearReceiptDraft();
      notifyDataChanged();
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
      setApiBusy(null);
    }
  }

  async function openReceipt(id: number) {
    try {
      setDetail(await getPurchase(id));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function startEdit(id: number) {
    try {
      const next = await getPurchase(id);
      setEditingId(id);
      setPurchaseDate(next.purchase.purchaseDate);
      setVendor(next.purchase.vendor ?? "");
      setNotes(next.purchase.notes ?? "");
      setDetail(null);
      setFormOpen(true);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function onLookupSku() {
    if (!sku.trim()) return;
    if (matchedSku?.imagePath) {
      setCatalogImagePath(matchedSku.imagePath);
    }
    setLookupBusy(true);
    setApiBusy(t("api.busyCatalog"));
    try {
      const found = await fillFromCatalog(sku.trim(), productType);
      if (!matchedSku) {
        setSku(found.sku);
        setName(found.name);
        setProductType(found.productType);
        setSeries(found.series);
      }
      if (found.imagePath) setCatalogImagePath(found.imagePath);
      setMessage(
        found.imagePath
          ? `${t("catalog.fetchOk", { source: found.source, name: found.name })} ${t("catalog.photoSaved")}`
          : t("catalog.fetchOk", { source: found.source, name: found.name }),
      );
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLookupBusy(false);
      setApiBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {apiBusy ? (
        <BusyOverlay
          blocking={false}
          title={apiBusy}
          etaLabel={formatBusyEta(
            apiBusyStarted.current,
            undefined,
            undefined,
            apiBusyNow,
            (n) => t("api.eta", { n }),
            t("api.etaWait"),
          )}
        />
      ) : null}
      {error ? <p className="app-error">{error}</p> : null}
      <StatusOk text={message} onClose={() => setMessage(null)} />

      <div className="app-card overflow-hidden">
        <button
          type="button"
          className={`app-disclosure${formOpen ? " is-open" : ""}`}
          aria-expanded={formOpen}
          onClick={() => {
            setFormOpen((v) => !v);
          }}
        >
          <span>
            <span className="app-disclosure-title">
              {editingId != null ? t("receipts.editTitle") : t("receipts.addTitle")}
            </span>
            <span className="app-disclosure-sub block">
              {editingId != null ? t("receipts.editHint") : t("receipts.addStock")}
            </span>
          </span>
          <span className={`app-disclosure-chevron${formOpen ? " is-open" : ""}`} aria-hidden>
            ▸
          </span>
        </button>
        {formOpen ? (
      <form onSubmit={onSubmit} className="grid gap-3 border-t border-[var(--border)] p-5 md:grid-cols-3">
        {editingId == null ? (
        <>
        <div className="md:col-span-3">
        <Field
          label={
            <span className="inline-flex items-center gap-1.5">
              {t("field.sku")} * <InfoHover text={t("receipts.intro")} />
            </span>
          }
        >
          <div className="flex gap-2">
            <input
              className="app-input flex-1"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              placeholder="75301"
              required={extraLines.length === 0}
            />
            <button
              type="button"
              className="app-btn app-btn-secondary shrink-0"
              disabled={!sku.trim() || lookupBusy}
              onClick={() => void onLookupSku()}
            >
              {t("catalog.fetchApi")}
            </button>
            {sku.trim() ? (
              <SkuLink
                sku={sku.trim()}
                productType={productType}
                className="app-btn app-btn-secondary shrink-0"
              >
                {t("receipts.catalog")}
              </SkuLink>
            ) : null}
          </div>
        </Field>
        </div>

        <div className="md:col-span-3">
        <Field label={matchedSku ? t("field.nameFromDb") : `${t("field.name")} *`}>
          <input
            className="app-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required={!matchedSku && extraLines.length === 0}
            readOnly={Boolean(matchedSku)}
          />
        </Field>
        {matchedSku || sku.trim() ? (
          <p className="app-muted mt-2 rounded-xl bg-[var(--surface-2)] px-3 py-2 text-sm">
            {matchedSku
              ? t("receipts.skuMatched", {
                  sku: matchedSku.sku,
                  name: matchedSku.name,
                })
              : t("receipts.skuNewHint")}
          </p>
        ) : null}
        </div>

        {locations.length > 1 ? (
          <Field label={t("field.warehouse")}>
            <select
              className="app-input"
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
            >
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {locationLabel(location)}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <Field label={t("field.warehouse")}>
            <input
              className="app-input"
              value={locations[0]?.name ?? "—"}
              readOnly
            />
          </Field>
        )}

        {!matchedSku ? (
          <>
            <Field label={t("field.type")}>
              <ProductTypeSelect value={productType} onChange={setProductType} />
            </Field>
            <Field label={t("field.seriesTheme")}>
              <input
                className="app-input"
                value={series}
                onChange={(e) => setSeries(e.target.value)}
              />
            </Field>
          </>
        ) : null}

        <Field label={t("field.condition")}>
          <ConditionSelect value={conditionLabel} onChange={setConditionLabel} />
        </Field>
        <Field label={`${t("field.qty")} *`}>
          <input
            className="app-input"
            type="number"
            min={1}
            max={9999}
            step={1}
            value={quantity}
            onChange={(e) => {
              const value = e.target.value;
              setQuantity(value);
              const n = Number(value);
              if (!Number.isInteger(n) || n <= 0 || n > 9999) return;
              setPieceCosts((prev) => resizePieceCosts(prev, n, unitCost));
            }}
            required={extraLines.length === 0 || Boolean(sku.trim())}
          />
        </Field>
        {Number(quantity) > 1 ? (
          <div className="md:col-span-3 grid gap-3 md:grid-cols-2">
            {resizePieceCosts(pieceCosts, Number(quantity), unitCost).map((value, index) => (
              <Field key={index} label={`${t("field.pricePiece", { n: index + 1 })} *`}>
                <input
                  className="app-input"
                  maxLength={MONEY_INPUT_MAX_LEN}
                  value={value}
                  onChange={(e) => {
                    const next = resizePieceCosts(pieceCosts, Number(quantity), unitCost);
                    next[index] = limitMoneyDraft(e.target.value);
                    setPieceCosts(next);
                    if (index === 0) setUnitCost(next[index]);
                  }}
                  placeholder="199,99"
                  required={extraLines.length === 0 || Boolean(sku.trim())}
                />
              </Field>
            ))}
            <div className="md:col-span-3">
              <button
                type="button"
                className="app-btn app-btn-secondary"
                onClick={() => {
                  const n = Number(quantity);
                  const first = pieceCosts[0] || unitCost;
                  setUnitCost(first);
                  setPieceCosts(Array.from({ length: n }, () => first));
                }}
              >
                {t("receipts.samePriceAll")}
              </button>
            </div>
          </div>
        ) : (
          <Field label={`${t("field.priceEach")} *`}>
            <input
              className="app-input"
              maxLength={MONEY_INPUT_MAX_LEN}
              value={unitCost}
              onChange={(e) => {
                const next = limitMoneyDraft(e.target.value);
                setUnitCost(next);
                setPieceCosts([next]);
              }}
              placeholder="199,99"
              required={extraLines.length === 0 || Boolean(sku.trim())}
            />
          </Field>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={receivedFree}
            onChange={(e) => setReceivedFree(e.target.checked)}
          />
          {t("field.receivedFree")}
        </label>
        <Field label={t("field.delivery")}>
          <input
            className="app-input"
            value={shippingCost}
            maxLength={MONEY_INPUT_MAX_LEN}
            onChange={(e) => setShippingCost(limitMoneyDraft(e.target.value))}
            placeholder="0,00"
          />
        </Field>
        <ShippingPreview
          quantity={quantity}
          pieceCosts={Number(quantity) > 1 ? pieceCosts : [unitCost]}
          shippingCost={shippingCost}
        />
        </>
        ) : null}
        <Field label={`${t("field.receiveDate")} *`}>
          <input
            className="app-input"
            type="date"
            value={purchaseDate}
            onChange={(e) => setPurchaseDate(e.target.value)}
            required
          />
        </Field>
        <Field label={t("field.source")}>
          <input
            className="app-input"
            value={vendor}
            onChange={(e) => setVendor(e.target.value)}
          />
        </Field>
        <Field label={t("field.notes")}>
          <textarea
            className="app-input"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
        {editingId == null ? (
          <>
        <Field label={t("field.photos")}>
          <div className="flex flex-col gap-2">
            <button type="button" className="app-btn app-btn-secondary" onClick={() => void onPickPhotos()}>
              {t("receipts.addPhotos")}
            </button>
            <span className="app-muted text-xs">
              {photoPaths.length
                ? t("receipts.photosPicked", { count: photoPaths.length })
                : t("common.noPhotos")}
            </span>
          </div>
        </Field>
        {productType === "SET" ? (
          <label className="md:col-span-3 flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={addMinifigs}
              onChange={(e) => setAddMinifigs(e.target.checked)}
            />
            <span>{t("receipts.addMinifigs")}</span>
          </label>
        ) : null}
          </>
        ) : null}

        {editingId == null && extraLines.length > 0 ? (
          <div className="md:col-span-3 flex flex-col gap-1 text-sm">
            <span className="app-muted">{t("receipts.lineList")}</span>
            {extraLines.map((line, index) => (
              <div key={`${line.sku}-${index}`} className="flex items-center justify-between gap-2">
                <span>
                  {line.sku} · {line.name} · {line.quantity}
                </span>
                <button
                  type="button"
                  className="app-btn app-btn-secondary"
                  onClick={() => setExtraLines((rows) => rows.filter((_, i) => i !== index))}
                >
                  {t("receipts.removeLine")}
                </button>
              </div>
            ))}
          </div>
        ) : null}
        <div className="md:col-span-3 flex flex-wrap items-center gap-2">
          {editingId == null ? (
            <button
              type="button"
              className="app-btn app-btn-secondary"
              disabled={saving || !sku.trim()}
              onClick={onAddAnother}
            >
              {t("receipts.addAnother")}
            </button>
          ) : null}
          <button
            type="button"
            className="app-btn app-btn-danger"
            onClick={() => {
              resetForm();
              setFormOpen(false);
              if (editingId == null) void clearReceiptDraft();
            }}
          >
            {t("common.cancel")}
          </button>
          {editingId == null ? (
            <button
              type="button"
              className="app-btn app-btn-secondary"
              disabled={saving}
              onClick={() => {
                void saveReceiptDraft({
                  sku,
                  name,
                  productType,
                  series,
                  quantity,
                  unitCost,
                  pieceCosts,
                  shippingCost,
                  locationId,
                  purchaseDate,
                  vendor,
                  notes,
                  conditionLabel,
                  photoPaths,
                  catalogImagePath,
                  addMinifigs,
                  extraLines,
                }).then(() => setMessage(t("msg.draftSaved")));
              }}
            >
              {t("common.save")}
            </button>
          ) : null}
          <button
            type="submit"
            disabled={saving || (editingId == null && locations.length === 0)}
            className="app-btn app-btn-primary ml-auto"
          >
            {editingId != null ? t("common.save") : t("receipts.addStock")}
          </button>
        </div>
      </form>
        ) : null}
      </div>

      {detail ? (
        <PaperPreview
          title={receiptPrintInput(detail, t, format).title}
          html={purchasePreviewHtml(detail, t, format)}
          printLabel={t("receipts.print")}
          onPrint={() => printPurchasePreview(detail, t, format)}
          onClose={() => setDetail(null)}
        />
      ) : null}

      <section className="app-table-wrap">
        <div className="border-b border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 font-semibold">
          {t("receipts.history")}
        </div>
        <table className="app-table">
          <thead>
            <tr>
              {(
                [
                  ["number", t("field.number")],
                  ["date", t("field.date")],
                  ["source", t("field.source")],
                  ["qty", t("field.qty")],
                  ["total", t("field.totalPrice")],
                ] as const
              ).map(([key, label]) => (
                <SortTh
                  key={key}
                  label={label}
                  hint={t("field.sortHint")}
                  active={receiptSort.spec?.key === key}
                  onClick={() => receiptSort.toggle(key)}
                />
              ))}
              <th>{t("field.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="app-muted">
                  {t("common.loading")}
                </td>
              </tr>
            ) : receipts.length === 0 ? (
              <tr>
                <td colSpan={6} className="app-muted">
                  {t("common.empty")}
                </td>
              </tr>
            ) : (
              receiptSort
                .apply(receipts, (row, key) =>
                  key === "date"
                    ? row.purchaseDate
                    : key === "source"
                      ? row.vendor ?? ""
                      : key === "qty"
                        ? row.itemCount
                        : key === "total"
                          ? row.itemsTotalGrosze
                          : receiptDocLabel(row.orderNumber, row.id),
                )
                .map((row) => (
                <tr key={row.id}>
                  <td className="font-medium">
                    {receiptDocLabel(row.orderNumber, row.id)}
                  </td>
                  <td>{formatDate(row.purchaseDate)}</td>
                  <td>{row.vendor ?? "—"}</td>
                  <td>{row.itemCount}</td>
                  <td>{format(row.itemsTotalGrosze)}</td>
                  <td>
                    <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      className="text-[var(--accent)] hover:underline"
                      onClick={() => void openReceipt(row.id)}
                    >
                      {t("receipts.preview")}
                    </button>
                    <button
                      type="button"
                      className="text-[var(--accent)] hover:underline"
                      onClick={() =>
                        void getPurchase(row.id)
                          .then((purchase) => printPurchasePreview(purchase, t, format))
                          .catch((err) => setError(errorMessage(err)))
                      }
                    >
                      {t("receipts.print")}
                    </button>
                    <button
                      type="button"
                      className="text-[var(--accent)] hover:underline"
                      onClick={() => void startEdit(row.id)}
                    >
                      {t("common.edit")}
                    </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function resizePieceCosts(current: string[], qty: number, fallback: string): string[] {
  const fill = current.find((value) => value.trim()) || fallback;
  return Array.from({ length: qty }, (_, i) => current[i] ?? fill);
}

function ShippingPreview({
  quantity,
  pieceCosts,
  shippingCost,
}: {
  quantity: string;
  pieceCosts: string[];
  shippingCost: string;
}) {
  const { t } = useI18n();
  const { format, parse } = useMoney();
  const qty = Number(quantity);
  const shipping = shippingCost.trim() ? parse(shippingCost) : 0;
  if (!Number.isInteger(qty) || qty <= 0 || qty > 9999) return null;
  const bases: number[] = [];
  for (let i = 0; i < qty; i += 1) {
    const cost = parse(pieceCosts[i] ?? pieceCosts[0] ?? "");
    if (typeof cost !== "number") return null;
    bases.push(cost);
  }
  if (typeof shipping !== "number" || shipping <= 0) return null;
  const shares = allocateExtra(bases, shipping);
  const sum = shares.reduce((acc, value) => acc + value, 0);
  return (
    <p className="app-muted text-sm md:col-span-3">
      {t("receipts.shippingPreview", {
        shipping: format(shipping),
        count: qty,
        from: format(Math.min(...shares)),
        to: format(Math.max(...shares)),
        sum: format(sum),
      })}
    </p>
  );
}

function receiptPrintInput(
  detail: PurchaseDetail,
  t: (key: MessageKey, vars?: Record<string, string | number>) => string,
  format: (grosze: number) => string,
): ReceiptPrintInput {
  return {
    title: t("receipts.purchaseTitle", {
      order: receiptDocLabel(detail.purchase.orderNumber, detail.purchase.id),
    }),
    date: formatDate(detail.purchase.purchaseDate),
    vendor: detail.purchase.vendor ?? "—",
    extra: format(detail.purchase.extraCostsGrosze),
    total: format(detail.purchase.itemsTotalGrosze + detail.purchase.extraCostsGrosze),
    skuLabel: t("field.sku"),
    itemLabel: t("field.instance"),
    nameLabel: t("field.name"),
    priceLabel: t("common.price"),
    meta: [
      detail.locationName ? `${t("field.warehouse")}: ${detail.locationName}` : "",
      `${t("field.delivery")}: ${format(detail.purchase.extraCostsGrosze)}`,
      visibleCsvNotes(detail.purchase.notes)
        ? `${t("field.notes")}: ${visibleCsvNotes(detail.purchase.notes)}`
        : "",
    ]
      .filter(Boolean)
      .join(" · "),
    lines: detail.items.map((item) => ({
      sku: item.productSku,
      instance: item.instanceNumber || "—",
      name: item.conditionLabel
        ? `${item.productName} · ${conditionDisplay(item.conditionLabel, t)}`
        : item.productName,
      price: format(item.unitCostGrosze),
    })),
  };
}

function isCsvPurchase(orderNumber: string | null | undefined): boolean {
  const raw = (orderNumber ?? "").trim();
  return /^(CSV|XML)\b/i.test(raw) || /^IMPORT-/i.test(raw);
}

function purchaseImages(detail: PurchaseDetail): Record<string, string> {
  const images: Record<string, string> = {};
  for (const item of detail.items) {
    const src = catalogSrc(item.productSku);
    if (src) images[item.productSku] = src;
  }
  return images;
}

function purchasePreviewHtml(
  detail: PurchaseDetail,
  t: (key: MessageKey, vars?: Record<string, string | number>) => string,
  format: (grosze: number) => string,
): string {
  const title = receiptPrintInput(detail, t, format).title;
  if (isCsvPurchase(detail.purchase.orderNumber)) {
    return csvImportDocumentHtml(detail, title, t, format, purchaseImages(detail));
  }
  return receiptDocumentHtml(receiptPrintInput(detail, t, format));
}

function printPurchasePreview(
  detail: PurchaseDetail,
  t: (key: MessageKey, vars?: Record<string, string | number>) => string,
  format: (grosze: number) => string,
): void {
  if (isCsvPurchase(detail.purchase.orderNumber)) {
    const title = receiptPrintInput(detail, t, format).title;
    printHtmlDocument(title, csvImportDocumentBody(detail, title, t, format, purchaseImages(detail)));
    return;
  }
  printReceiptDocument(receiptPrintInput(detail, t, format));
}

function receiptDocLabel(orderNumber: string | null | undefined, id: number): string {
  const raw = (orderNumber ?? "").trim() || `#${id}`;
  if (/^IMPORT-BL/i.test(raw)) {
    return `XML ${raw.replace(/^IMPORT-BL-?/i, "")}`;
  }
  if (/^IMPORT-/i.test(raw)) {
    return `CSV ${raw.replace(/^IMPORT-[A-Z-]+/i, "")}`;
  }
  if (/^CSV\b/i.test(raw)) return raw;
  if (/^PZ\b/i.test(raw)) return raw;
  return `PZ ${raw.replace(/^PRZ-/i, "")}`;
}

function Field({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="app-muted">{label}</span>
      {children}
    </label>
  );
}
