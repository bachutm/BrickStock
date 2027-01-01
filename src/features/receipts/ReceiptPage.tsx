import { open } from "@tauri-apps/plugin-dialog";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { SortTh, useClientSort } from "../../components/SortTh";
import { BusyOverlay } from "../../components/BusyOverlay";
import { StatusOk } from "../../components/StatusOk";
import { useConfirm } from "../../components/ConfirmDialog";
import { ConditionSelect } from "../../components/ConditionSelect";
import { InfoHover } from "../../components/InfoHover";
import { ProductTypeSelect } from "../../components/ProductTypeSelect";
import { SkuLink } from "../../components/SkuLink";
import { type MessageKey, useI18n } from "../../i18n";
import { errorMessage } from "../../lib/api";
import { notifyDataChanged, useDataReload } from "../../lib/dataEvents";
import { formatDate, formatDateTime } from "../../lib/date";
import { addInventoryPhoto } from "../../lib/inventoryApi";
import { locationLabel } from "../../lib/locationLabel";
import { listLocations } from "../../lib/locationsApi";
import { useMoney } from "../../lib/CurrencyProvider";
import { allocateExtra, MONEY_INPUT_MAX_LEN, limitMoneyDraft } from "../../lib/money";
import { listProducts, markWanted } from "../../lib/productsApi";
import { loadUnwantOnStock } from "../../lib/wantedPrefs";
import { deleteReceipt, getPurchase, listPurchases, updatePurchaseItems, updatePurchaseMeta } from "../../lib/purchasesApi";
import { ensureCatalogPhoto, fillFromCatalog, skusMatch } from "../../lib/catalogLookup";
import { conditionDisplay } from "../../lib/condition";
import { formatBusyEta } from "../../lib/apiProgress";
import { createReceipt, type ReceiptLine } from "../../lib/receiptsApi";
import {
  deleteReceiptDraft,
  listReceiptDrafts,
  receiptDraftLabel,
  receiptDraftStats,
  saveReceiptDraft,
  type ReceiptDraft,
  type SavedReceiptDraft,
} from "../../lib/receiptDraft";
import { printReceiptDocument, receiptDocumentHtml, type ReceiptPrintInput } from "./printReceipt";
import { csvImportDocumentBody, csvImportDocumentHtml, visibleCsvNotes } from "../../lib/csvImportDoc";
import { printHtmlDocument } from "../../lib/printDoc";
import { catalogSrc } from "../../lib/catalogSrc";
import { PaperPreview } from "../../components/PaperPreview";
import { FilePreview } from "../../components/FilePreview";
import { fileSrc } from "../../lib/fileSrc";
import {
  getSalesChannels,
  lookupCatalogPrice,
  lookupCatalogPriceGuides,
  lookupSetMinifigs,
  type CatalogPriceGuides,
} from "../../lib/settingsApi";
import {
  addAccountingDoc,
  listAccountingDocs,
  listPurchaseDocMarks,
  readAccountingDoc,
  readPreviewPath,
  type AccountingDocPreview,
  type AccountingDocRow,
  type PurchaseDocMarks,
} from "../../lib/accountingApi";
import { PurchaseDocMark } from "../../components/PurchaseDocMark";
import type { Location } from "../../types/location";
import type { Product } from "../../types/product";
import type { PurchaseDetail, PurchaseSummary } from "../../types/purchase";

const PHOTO_EXTENSIONS = [
  "jpg",
  "jpeg",
  "jfif",
  "png",
  "webp",
  "gif",
  "bmp",
  "tif",
  "tiff",
  "svg",
  "avif",
  "ico",
  "heic",
  "heif",
];
const DOC_GRAPHIC_EXTENSIONS = ["pdf", ...PHOTO_EXTENSIONS];
const DOC_TEXT_EXTENSIONS = [
  "txt",
  "csv",
  "xml",
  "html",
  "htm",
  "md",
  "rtf",
  "doc",
  "docx",
  "odt",
  "xls",
  "xlsx",
];

type ExtraLine = {
  sku: string;
  name: string;
  productType: string;
  series: string;
  releaseYear: string;
  pieceCount: string;
  quantity: number;
  unitCosts: number[];
  conditionLabel: string;
  imagePath: string | null;
  photoPaths: string[];
  addMinifigs: boolean;
  marketValueGrosze: number | null;
};

type GridRow = {
  sku: string;
  name: string;
  productType: string;
  series: string;
  releaseYear: string;
  pieceCount: string;
  quantity: string;
  unitCost: string;
  pieceCosts: string[];
  conditionLabel: string;
  imagePath: string | null;
  photoPaths: string[];
  addMinifigs: boolean;
  marketValue: string;
};

const DEFAULT_GRID_ROWS = 5;

function emptyGridRow(): GridRow {
  return {
    sku: "",
    name: "",
    productType: "SET",
    series: "",
    releaseYear: "",
    pieceCount: "",
    quantity: "1",
    unitCost: "",
    pieceCosts: [""],
    conditionLabel: "New",
    imagePath: null,
    photoPaths: [],
    addMinifigs: false,
    marketValue: "",
  };
}

function defaultGridRows(): GridRow[] {
  return Array.from({ length: DEFAULT_GRID_ROWS }, emptyGridRow);
}

function padGridRows(rows: GridRow[]): GridRow[] {
  const next = [...rows];
  while (next.length < DEFAULT_GRID_ROWS) next.push(emptyGridRow());
  return next;
}

function isBlankGridRow(row: GridRow): boolean {
  return (
    !row.sku.trim() &&
    !row.name.trim() &&
    !row.unitCost.trim() &&
    row.pieceCosts.every((value) => !value.trim()) &&
    !row.marketValue.trim()
  );
}

function resizePieceCosts(current: string[], qty: number, fallback: string): string[] {
  const fill = current.find((value) => value.trim()) || fallback;
  return Array.from({ length: qty }, (_, i) => current[i] ?? fill);
}

function normalizeGridRow(row: Partial<GridRow> & { unitCost?: string }): GridRow {
  const base = emptyGridRow();
  const unitCost = row.unitCost ?? base.unitCost;
  return {
    ...base,
    ...row,
    unitCost,
    pieceCosts: row.pieceCosts && row.pieceCosts.length > 0 ? row.pieceCosts : [unitCost],
    photoPaths: row.photoPaths ?? [],
    addMinifigs: Boolean(row.addMinifigs),
    imagePath: row.imagePath ?? null,
    marketValue: row.marketValue ?? "",
  };
}

function todayIso(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function ReceiptPage({ active = true }: { active?: boolean }) {
  const { t } = useI18n();
  const { confirm, dialog } = useConfirm();
  const { format, parse } = useMoney();
  const [locations, setLocations] = useState<Location[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [receipts, setReceipts] = useState<PurchaseSummary[]>([]);
  const receiptSort = useClientSort<PurchaseSummary>();
  const [detail, setDetail] = useState<PurchaseDetail | null>(null);
  const [gridRows, setGridRows] = useState<GridRow[]>(defaultGridRows());
  const [formStep, setFormStep] = useState(0);
  const [shippingCost, setShippingCost] = useState("");
  const [locationId, setLocationId] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(todayIso);
  const [vendor, setVendor] = useState("");
  const [shops, setShops] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [photoPaths, setPhotoPaths] = useState<string[]>([]);
  const [addMinifigs, setAddMinifigs] = useState(false);
  const [fetchPhotos, setFetchPhotos] = useState(true);
  const [receivedFree, setReceivedFree] = useState(false);
  const [purchaseDocPath, setPurchaseDocPath] = useState<string | null>(null);
  const [purchaseDocKind, setPurchaseDocKind] = useState<"invoice" | "receipt">("invoice");
  const [docMarks, setDocMarks] = useState<PurchaseDocMarks | null>(null);
  const [savedDocs, setSavedDocs] = useState<AccountingDocRow[]>([]);
  const [filePreview, setFilePreview] = useState<AccountingDocPreview | null>(null);
  const [editLocationName, setEditLocationName] = useState<string | null>(null);
  const [listTab, setListTab] = useState<"history" | "drafts">("history");
  const [drafts, setDrafts] = useState<SavedReceiptDraft[]>([]);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [priceGuides, setPriceGuides] = useState<
    Array<{
      sku: string;
      name: string;
      conditionLabel: string;
      marketValue: string;
      guides: CatalogPriceGuides | null;
    }>
  >([]);
  const [priceGuidesBusy, setPriceGuidesBusy] = useState(false);
  const [conditionPick, setConditionPick] = useState<
    | { scope: "row"; index: number }
    | { scope: "edit"; inventoryItemId: number }
    | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  useEffect(() => {
    if (!active) setFormOpen(false);
  }, [active]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editItems, setEditItems] = useState<
    Array<{
      inventoryItemId: number;
      sku: string;
      name: string;
      instanceNumber: string;
      conditionLabel: string;
      price: string;
      status: string;
    }>
  >([]);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [apiBusy, setApiBusy] = useState<string | null>(null);
  const apiBusyStarted = useRef<number | null>(null);
  const [apiBusyNow, setApiBusyNow] = useState(() => Date.now());
  const draftReady = useRef(false);
  const draftIdRef = useRef<string | null>(null);
  const draftSaveChain = useRef(Promise.resolve());
  const draftPayloadRef = useRef<ReceiptDraft | null>(null);

  useEffect(() => {
    if (!apiBusy) {
      apiBusyStarted.current = null;
      return;
    }
    if (apiBusyStarted.current == null) apiBusyStarted.current = Date.now();
    const tick = window.setInterval(() => setApiBusyNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [apiBusy]);

  const refreshDrafts = useCallback(async () => {
    const rows = await listReceiptDrafts();
    setDrafts(rows);
  }, []);

  function rememberDraftId(id: string | null) {
    draftIdRef.current = id;
    setActiveDraftId(id);
  }

  function persistDraft(): Promise<string> {
    const run = draftSaveChain.current.then(async () => {
      const payload = draftPayloadRef.current ?? currentDraft();
      const id = await saveReceiptDraft(payload, draftIdRef.current);
      rememberDraftId(id);
      await refreshDrafts();
      return id;
    });
    draftSaveChain.current = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  function currentDraft(): ReceiptDraft {
    return {
      sku: "",
      name: "",
      productType: "SET",
      series: "",
      quantity: "1",
      unitCost: "",
      pieceCosts: [""],
      shippingCost,
      locationId,
      purchaseDate,
      vendor,
      notes,
      conditionLabel: "New",
      photoPaths,
      catalogImagePath: null,
      addMinifigs,
      fetchPhotos,
      extraLines: [],
      gridRows,
    };
  }

  function applyDraft(draft: ReceiptDraft) {
    const rows =
      draft.gridRows && draft.gridRows.length > 0
        ? draft.gridRows
        : [
            ...draft.extraLines.map((line) => ({
              sku: line.sku,
              name: line.name,
              productType: line.productType,
              series: line.series,
              quantity: String(line.quantity),
              unitCost: ((line.unitCosts[0] ?? 0) / 100).toFixed(2).replace(".", ","),
              pieceCosts: line.unitCosts.map((cost) => (cost / 100).toFixed(2).replace(".", ",")),
              conditionLabel: line.conditionLabel,
              imagePath: line.imagePath,
              photoPaths: line.photoPaths,
              addMinifigs: line.addMinifigs,
            })),
            ...(draft.sku.trim()
              ? [
                  {
                    sku: draft.sku,
                    name: draft.name,
                    productType: draft.productType,
                    series: draft.series,
                    quantity: draft.quantity,
                    unitCost: draft.unitCost,
                    pieceCosts: draft.pieceCosts,
                    conditionLabel: draft.conditionLabel,
                    imagePath: draft.catalogImagePath,
                    photoPaths: draft.photoPaths,
                  },
                ]
              : []),
          ];
    setGridRows(padGridRows(rows.length > 0 ? rows.map((row) => normalizeGridRow(row)) : []));
    setShippingCost(draft.shippingCost);
    setLocationId(draft.locationId);
    setPurchaseDate(draft.purchaseDate);
    setVendor(draft.vendor);
    setNotes(draft.notes);
    setPhotoPaths(draft.photoPaths);
    setAddMinifigs(draft.addMinifigs);
    setFetchPhotos(draft.fetchPhotos !== false);
    setFormStep(0);
    setEditingId(null);
  }

  useEffect(() => {
    void refreshDrafts().finally(() => {
      draftReady.current = true;
    });
  }, [refreshDrafts]);

  useEffect(() => {
    if (!draftReady.current || editingId != null || !formOpen) return;
    const blank = gridRows.every(isBlankGridRow);
    if (blank && !vendor.trim() && !notes.trim()) return;
    draftPayloadRef.current = currentDraft();
    void persistDraft();
  }, [
    gridRows,
    shippingCost,
    locationId,
    purchaseDate,
    vendor,
    notes,
    photoPaths,
    addMinifigs,
    fetchPhotos,
    editingId,
    formOpen,
  ]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [locationRows, productRows, purchaseRows, shopRow, marks] = await Promise.all([
        listLocations(),
        listProducts({ sortBy: "sku", sortDir: "asc" }),
        listPurchases(100),
        getSalesChannels().catch(() => ({ decided: false, channels: [], rejected: [] })),
        listPurchaseDocMarks().catch(() => null),
      ]);
      setLocations(locationRows);
      setProducts(productRows);
      setReceipts(purchaseRows);
      setShops(shopRow.channels);
      setDocMarks(marks);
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

  function formHasDraft() {
    return !(gridRows.every(isBlankGridRow) && !vendor.trim() && !notes.trim());
  }

  async function closeReceiptForm(keep: boolean) {
    await draftSaveChain.current;
    const id = draftIdRef.current;
    const had = formHasDraft() || Boolean(id);
    if (keep) {
      if (had) {
        draftPayloadRef.current = currentDraft();
        await persistDraft();
      }
      rememberDraftId(null);
      resetForm();
      setFormOpen(false);
      if (had) {
        setListTab("drafts");
        setMessage(t("receipts.draftSaved"));
      }
      return;
    }
    if (id) await deleteReceiptDraft(id);
    rememberDraftId(null);
    resetForm();
    setFormOpen(false);
    await refreshDrafts();
  }

  async function onCancelReceipt() {
    if (editingId != null || (!formHasDraft() && !draftIdRef.current)) {
      rememberDraftId(null);
      resetForm();
      setFormOpen(false);
      return;
    }
    const choice = await confirm({
      title: t("receipts.cancelTitle"),
      message: t("receipts.cancelAsk"),
      confirmLabel: t("receipts.cancelDelete"),
      altLabel: t("receipts.cancelKeep"),
      cancelLabel: t("common.back"),
      danger: true,
    });
    if (choice === false) return;
    await closeReceiptForm(choice === "skip");
  }

  function resetForm() {
    setGridRows(defaultGridRows());
    setFormStep(0);
    setShippingCost("");
    setVendor("");
    setNotes("");
    setPhotoPaths([]);
    setAddMinifigs(false);
    setFetchPhotos(true);
    setReceivedFree(false);
    setPurchaseDocPath(null);
    setSavedDocs([]);
    setPurchaseDocKind("invoice");
    setPurchaseDate(todayIso());
    setEditingId(null);
    setEditItems([]);
    setEditLocationName(null);
    setConditionPick(null);
  }

  async function onPickPhotos() {
    const selected = await open({
      multiple: true,
      filters: [{ name: t("dialog.photos"), extensions: PHOTO_EXTENSIONS }],
    });
    if (!selected) return;
    setPhotoPaths(Array.isArray(selected) ? selected : [selected]);
  }

  async function pickRowPhotos(index: number) {
    const selected = await open({
      multiple: true,
      filters: [{ name: t("dialog.photos"), extensions: PHOTO_EXTENSIONS }],
    });
    if (!selected) return;
    patchRow(index, { photoPaths: Array.isArray(selected) ? selected : [selected] });
  }

  async function previewPath(path: string) {
    try {
      setFilePreview(await readPreviewPath(path));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function previewSavedDoc(id: number) {
    try {
      setFilePreview(await readAccountingDoc(id));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function previewPurchaseDocs(purchaseId: number) {
    try {
      const docs = (await listAccountingDocs()).filter((row) => row.purchaseId === purchaseId);
      if (!docs[0]) {
        setError(t("item.purchaseDocsEmpty"));
        return;
      }
      await previewSavedDoc(docs[0].id);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function onPickPurchaseDoc() {
    const selected = await open({
      multiple: false,
      filters: [
        { name: t("dialog.graphics"), extensions: DOC_GRAPHIC_EXTENSIONS },
        { name: t("dialog.texts"), extensions: DOC_TEXT_EXTENSIONS },
      ],
    });
    if (!selected || Array.isArray(selected)) return;
    setPurchaseDocPath(selected);
  }

  async function attachPurchaseDoc(purchaseId: number, date: string) {
    if (!purchaseDocPath) return;
    await addAccountingDoc({
      docDate: date,
      docType: purchaseDocKind === "invoice" ? t("receipts.docInvoice") : t("receipts.docReceipt"),
      sourcePath: purchaseDocPath,
      purchaseId,
    });
  }

  function moneyInput(grosze: number): string {
    return (grosze / 100).toFixed(2).replace(".", ",");
  }

  function findProduct(skuValue: string): Product | undefined {
    const trimmed = skuValue.trim();
    if (!trimmed) return undefined;
    return (
      products.find((product) => product.sku.toLowerCase() === trimmed.toLowerCase()) ??
      products.find((product) => skusMatch(product.sku, trimmed))
    );
  }

  function patchRow(index: number, patch: Partial<GridRow>) {
    setGridRows((rows) => rows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)));
  }

  function changeSku(index: number, value: string) {
    const found = findProduct(value);
    if (!found) {
      patchRow(index, { sku: value });
      return;
    }
    patchRow(index, {
      sku: value,
      name: found.name,
      productType: found.productType,
      series: found.series ?? "",
      releaseYear: found.releaseYear != null ? String(found.releaseYear) : "",
      pieceCount: found.pieceCount != null && found.pieceCount > 0 ? String(found.pieceCount) : "",
      imagePath: found.imagePath ?? null,
    });
  }

  function rowReady(row: GridRow): boolean {
    if (isBlankGridRow(row)) return false;
    if (!row.sku.trim()) return false;
    const known = findProduct(row.sku);
    if (!known && !row.name.trim()) return false;
    const qty = Number(row.quantity);
    if (!Number.isInteger(qty) || qty <= 0 || qty > 9999) return false;
    const priceFields = qty > 1 ? resizePieceCosts(row.pieceCosts, qty, row.unitCost) : [row.unitCost];
    for (let i = 0; i < qty; i += 1) {
      if (typeof parse(priceFields[i] ?? "") !== "number") return false;
    }
    if (row.marketValue.trim() && typeof parse(row.marketValue) !== "number") return false;
    return true;
  }

  function canAddGridRow(): boolean {
    if (gridRows.filter(isBlankGridRow).length >= DEFAULT_GRID_ROWS) return false;
    return gridRows.every((row) => isBlankGridRow(row) || rowReady(row));
  }

  function parseGrid(): ExtraLine[] | string {
    const lines: ExtraLine[] = [];
    for (const row of gridRows) {
      if (isBlankGridRow(row)) continue;
      if (!row.sku.trim()) return "err.skuRequired";
      const known = findProduct(row.sku);
      if (!known && !row.name.trim()) return "err.nameForNewSku";
      const qty = Number(row.quantity);
      if (!Number.isInteger(qty) || qty <= 0) return "err.qtyPositive";
      if (qty > 9999) return "err.qtyMax";
      const priceFields = qty > 1 ? resizePieceCosts(row.pieceCosts, qty, row.unitCost) : [row.unitCost];
      const costs: number[] = [];
      for (let i = 0; i < qty; i += 1) {
        const parsed = parse(priceFields[i] ?? "");
        if (typeof parsed === "string") return parsed;
        costs.push(parsed);
      }
      let marketValueGrosze: number | null = null;
      if (row.marketValue.trim()) {
        const parsedValue = parse(row.marketValue);
        if (typeof parsedValue === "string") return parsedValue;
        marketValueGrosze = parsedValue;
      }
      const skuValue = (known?.sku ?? row.sku).trim();
      const rowPhotos = [...row.photoPaths, ...photoPaths].filter(
        (path) => path !== row.imagePath,
      );
      lines.push({
        sku: skuValue,
        name: row.name.trim() || known?.name || skuValue,
        productType: row.productType,
        series: row.series.trim(),
        releaseYear: row.releaseYear.trim(),
        pieceCount: row.pieceCount.trim(),
        quantity: qty,
        unitCosts: costs,
        conditionLabel: row.conditionLabel,
        imagePath: fetchPhotos ? row.imagePath : null,
        photoPaths: rowPhotos,
        addMinifigs: (row.addMinifigs || addMinifigs) && row.productType === "SET",
        marketValueGrosze,
      });
    }
    if (lines.length === 0) return "err.skuRequired";
    return lines;
  }

  function goNext() {
    if (formStep === 0) {
      if (editingId == null) {
        const lines = parseGrid();
        if (typeof lines === "string") {
          setError(t(lines as MessageKey));
          return;
        }
      }
      setError(null);
      setFormStep(1);
      return;
    }
    if (formStep === 1) {
      const resolvedLocationId = locationId || (locations[0] ? String(locations[0].id) : "");
      if (editingId == null && !resolvedLocationId) {
        setError(t("err.noWarehouseMenu"));
        return;
      }
      setError(null);
      setFormStep(2);
      void loadPriceGuides();
    }
  }

  async function loadPriceGuides() {
    const rows =
      editingId == null
        ? gridRows
            .filter((row) => row.sku.trim())
            .map((row) => ({
              sku: row.sku.trim(),
              name: row.name.trim(),
              productType: row.productType,
              conditionLabel: row.conditionLabel,
              marketValue: row.marketValue,
            }))
        : editItems.map((item) => ({
            sku: item.sku,
            name: item.name,
            productType: "SET",
            conditionLabel: item.conditionLabel,
            marketValue: "",
          }));
    if (rows.length === 0) {
      setPriceGuides([]);
      return;
    }
    setPriceGuidesBusy(true);
    setApiBusy(t("receipts.priceGuideLoading"));
    const next = [];
    for (const row of rows) {
      try {
        const guides = await lookupCatalogPriceGuides(row.sku, row.productType, row.conditionLabel);
        next.push({
          sku: row.sku,
          name: row.name,
          conditionLabel: row.conditionLabel,
          marketValue: row.marketValue,
          guides,
        });
      } catch {
        next.push({
          sku: row.sku,
          name: row.name,
          conditionLabel: row.conditionLabel,
          marketValue: row.marketValue,
          guides: null,
        });
      }
    }
    setPriceGuides(next);
    setPriceGuidesBusy(false);
    setApiBusy(null);
  }

  function toReceiptLine(line: ExtraLine): ReceiptLine {
    return {
      sku: line.sku,
      name: line.name,
      productType: line.productType,
      series: line.series || null,
      releaseYear: /^\d{4}$/.test(line.releaseYear.trim()) ? Number(line.releaseYear) : null,
      pieceCount: /^\d+$/.test(line.pieceCount.trim()) ? Number(line.pieceCount) : null,
      quantity: line.quantity,
      unitCostGrosze: line.unitCosts[0] ?? 0,
      unitCostsGrosze: line.unitCosts,
      conditionLabel: line.conditionLabel,
      imagePath: line.imagePath,
      marketValueGrosze: line.marketValueGrosze,
    };
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (formStep < 2) {
      goNext();
      return;
    }
    if (editingId != null) {
      setSaving(true);
      try {
        await updatePurchaseMeta(editingId, {
          vendor: vendor.trim() || null,
          purchaseDate,
          notes: notes.trim() || null,
        });
        const itemEdits = [];
        for (const item of editItems) {
          const parsed = parse(item.price);
          if (typeof parsed === "string") {
            setError(parsed);
            setSaving(false);
            return;
          }
          itemEdits.push({
            inventoryItemId: item.inventoryItemId,
            unitCostGrosze: parsed,
            conditionLabel: item.conditionLabel.trim() || null,
          });
        }
        const updated = await updatePurchaseItems(editingId, itemEdits);
        await attachPurchaseDoc(updated.purchase.id, purchaseDate);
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
    const lines = parseGrid();
    if (typeof lines === "string") {
      setError(t(lines as MessageKey));
      setFormStep(0);
      return;
    }
    const resolvedLocationId = locationId || (locations[0] ? String(locations[0].id) : "");
    if (!resolvedLocationId) {
      setError(t("err.noWarehouseMenu"));
      setFormStep(1);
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
      if (fetchPhotos) {
        setApiBusy(t("api.busyCatalog"));
        for (const line of lines) {
          const path = await ensureCatalogPhoto(line.sku);
          if (!path) continue;
          line.imagePath = path;
        }
        setApiBusy(null);
      }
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
      await attachPurchaseDoc(created.purchase.id, purchaseDate);
      let offset = 0;
      for (const line of lines) {
        const slice = created.items.slice(offset, offset + line.quantity);
        offset += line.quantity;
        for (const item of slice) {
          for (const path of line.photoPaths) {
            if (line.imagePath && path === line.imagePath) continue;
            await addInventoryPhoto(item.inventoryItemId, path);
          }
        }
        if (loadUnwantOnStock() && slice[0]) {
          await markWanted(slice[0].productId, false);
        }
      }
      let figCount = 0;
      const figSkus: string[] = [];
      if (addMinifigs) {
        setApiBusy(t("settings.krMinifigsBusy"));
        const figCache = new Map<string, Awaited<ReturnType<typeof lookupSetMinifigs>>>();
        for (const line of lines) {
          if (!line.addMinifigs) continue;
          const key = line.sku.trim().toLowerCase();
          let figs = figCache.get(key);
          if (!figs) {
            figs = await lookupSetMinifigs(line.sku);
            figCache.set(key, figs);
          }
          figSkus.push(line.sku);
          if (figs.length > 0) {
            const figReceipt = await createReceipt({
              quantity: 1,
              unitCostGrosze: 0,
              locationId: Number(resolvedLocationId),
              purchaseDate,
              vendor: vendor.trim() || null,
              notes: `Z zestawu ${line.sku}`,
              conditionLabel: line.conditionLabel,
              receivedFree: true,
              lines: figs.map((fig) => ({
                sku: fig.sku,
                name: fig.name,
                productType: "FIGURE",
                quantity: fig.quantity * line.quantity,
                unitCostGrosze: 0,
                conditionLabel: line.conditionLabel,
                description: fig.rebrickableSku ?? null,
              })),
            });
            figCount += figReceipt.items.length;
          }
        }
        setApiBusy(null);
      }
      const warehouse =
        locations.find((location) => String(location.id) === resolvedLocationId)?.name ??
        "magazyn";
      const figNote =
        addMinifigs && figSkus.length > 0
          ? figCount > 0
            ? ` ${t("receipts.minifigsAdded", { count: figCount, sku: figSkus.join(", ") })}`
            : ` ${t("receipts.minifigsNone", { sku: figSkus.join(", ") })}`
          : "";
      setDetail(created);
      setMessage(
        t("msg.received", {
          count: created.items.length,
          warehouse,
          order: receiptDocLabel(created.purchase.orderNumber, created.purchase.id),
          skuNote: "",
        }) + figNote,
      );
      resetForm();
      setFormOpen(false);
      if (draftIdRef.current) {
        void deleteReceiptDraft(draftIdRef.current).then(() => refreshDrafts());
      }
      rememberDraftId(null);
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
      setFormStep(0);
      setPurchaseDate(next.purchase.purchaseDate);
      setVendor(next.purchase.vendor ?? "");
      setNotes(next.purchase.notes ?? "");
      setEditLocationName(next.locationName ?? null);
      setEditItems(
        next.items.map((item) => ({
          inventoryItemId: item.inventoryItemId,
          sku: item.productSku,
          name: item.productName,
          instanceNumber: item.instanceNumber,
          conditionLabel: item.conditionLabel ?? "",
          price: moneyInput(item.unitCostGrosze),
          status: item.status ?? "IN_STOCK",
        })),
      );
      setDetail(null);
      setFormOpen(true);
      setSavedDocs(
        (await listAccountingDocs().catch(() => [] as AccountingDocRow[])).filter(
          (row) => row.purchaseId === id,
        ),
      );
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function onDeleteReceipt(id: number, label: string) {
    const ok = await confirm({
      title: t("receipts.deleteTitle"),
      message: t("receipts.deleteMsg", { order: label }),
      confirmLabel: t("common.delete"),
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteReceipt(id);
      if (detail?.purchase.id === id) setDetail(null);
      if (editingId === id) {
        resetForm();
        setFormOpen(false);
      }
      await load();
      notifyDataChanged();
      setMessage(t("receipts.deleted", { order: label }));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function lookupRow(index: number) {
    const row = gridRows[index];
    if (!row?.sku.trim()) return;
    setLookupBusy(true);
    setApiBusy(t("api.busyCatalog"));
    try {
      const found = await fillFromCatalog(row.sku.trim(), row.productType);
      const imagePath = found.imagePath ?? (await ensureCatalogPhoto(found.sku));
      let marketValue = row.marketValue;
      let valuationNote = "";
      try {
        const price = await lookupCatalogPrice(found.sku, found.productType, row.conditionLabel);
        if (price != null && price > 0) {
          marketValue = moneyInput(price);
          valuationNote = ` ${t("receipts.valuationFilled", { value: format(price) })}`;
        } else {
          valuationNote = ` ${t("receipts.valuationMissing")}`;
        }
      } catch {
        valuationNote = ` ${t("receipts.valuationMissing")}`;
      }
      patchRow(index, {
        sku: found.sku,
        name: found.name,
        productType: found.productType,
        series: found.series,
        releaseYear: found.releaseYear,
        pieceCount: found.pieceCount,
        imagePath,
        marketValue,
      });
      setMessage(
        (imagePath
          ? `${t("catalog.fetchOk", { source: found.source, name: found.name })} ${t("catalog.photoSaved")}`
          : t("catalog.fetchOk", { source: found.source, name: found.name })) + valuationNote,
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
      {dialog}
      <StatusOk tone="error" text={error} onClose={() => setError(null)} />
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
      <form onSubmit={onSubmit} className="receipt-sheet border-t border-[var(--border)]">
        <div className="receipt-tabs" role="tablist">
          {(
            [
              [0, "receipts.tabItems"],
              [1, "receipts.tabSource"],
              [2, "receipts.tabConfirm"],
            ] as const
          ).map(([step, key]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={formStep === step}
              className={formStep === step ? "is-active" : ""}
              onClick={() => {
                setFormStep(step);
                if (step === 2) void loadPriceGuides();
              }}
            >
              {step + 1}. {t(key)}
            </button>
          ))}
        </div>

        {formStep === 0 ? (
          editingId == null ? (
            <div className="receipt-grid-wrap">
              <table className="receipt-grid">
                <thead>
                  <tr>
                    <th>
                      <span className="inline-flex items-center gap-1.5">
                        {t("field.sku")} * <InfoHover text={t("receipts.intro")} />
                      </span>
                    </th>
                    <th>{t("field.name")} *</th>
                    <th>{t("field.type")}</th>
                    <th>{t("field.seriesTheme")}</th>
                    <th>{t("field.year")}</th>
                    <th>{t("field.piecesShort")}</th>
                    <th>{t("field.qty")} *</th>
                    <th>{t("field.condition")}</th>
                    <th>{t("field.priceEach")} *</th>
                    <th>{t("field.valuation")}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {gridRows.map((row, index) => {
                    const known = findProduct(row.sku);
                    return (
                      <tr key={index}>
                        <td>
                          <div className="receipt-sku-cell">
                            <input
                              className="receipt-cell receipt-sku-input"
                              value={row.sku}
                              onChange={(event) => changeSku(index, event.target.value)}
                              placeholder="75301"
                            />
                            <button
                              type="button"
                              className="receipt-mini-btn"
                              disabled={!row.sku.trim() || lookupBusy}
                              title={t("catalog.fetchApi")}
                              aria-label={t("catalog.fetchApi")}
                              onClick={() => void lookupRow(index)}
                            >
                              {t("receipts.fetchApiShort")}
                            </button>
                            {row.sku.trim() ? (
                              <SkuLink
                                sku={row.sku.trim()}
                                productType={row.productType}
                                className="receipt-mini-btn"
                                title={t("receipts.catalog")}
                              >
                                {t("receipts.catalog")}
                              </SkuLink>
                            ) : null}
                          </div>
                        </td>
                        <td>
                          <input
                            className="receipt-cell"
                            value={row.name}
                            readOnly={Boolean(known)}
                            title={
                              row.sku.trim()
                                ? known
                                  ? t("receipts.skuMatched", { sku: known.sku, name: known.name })
                                  : t("receipts.skuNewHint")
                                : undefined
                            }
                            onChange={(event) => patchRow(index, { name: event.target.value })}
                          />
                        </td>
                        <td>
                          <ProductTypeSelect
                            className="receipt-cell"
                            value={row.productType}
                            onChange={(value) => patchRow(index, { productType: value })}
                          />
                        </td>
                        <td>
                          <input
                            className="receipt-cell"
                            value={row.series}
                            readOnly={Boolean(known)}
                            onChange={(event) => patchRow(index, { series: event.target.value })}
                          />
                        </td>
                        <td>
                          <input
                            className="receipt-cell receipt-qty"
                            value={row.releaseYear}
                            readOnly={Boolean(known?.releaseYear)}
                            inputMode="numeric"
                            onChange={(event) => patchRow(index, { releaseYear: event.target.value })}
                          />
                        </td>
                        <td>
                          <input
                            className="receipt-cell receipt-qty"
                            value={row.pieceCount}
                            readOnly={known?.pieceCount != null && known.pieceCount > 0}
                            inputMode="numeric"
                            onChange={(event) => patchRow(index, { pieceCount: event.target.value })}
                          />
                        </td>
                        <td>
                          <input
                            className="receipt-cell receipt-qty"
                            type="number"
                            min={1}
                            max={9999}
                            step={1}
                            value={row.quantity}
                            onChange={(event) => {
                              const value = event.target.value;
                              const qty = Number(value);
                              patchRow(index, {
                                quantity: value,
                                pieceCosts:
                                  Number.isInteger(qty) && qty > 0 && qty <= 9999
                                    ? resizePieceCosts(row.pieceCosts, qty, row.unitCost)
                                    : row.pieceCosts,
                              });
                            }}
                          />
                        </td>
                        <td>
                          <button
                            type="button"
                            className="receipt-condition-btn"
                            onClick={() => setConditionPick({ scope: "row", index })}
                          >
                            {conditionDisplay(row.conditionLabel, t)}
                          </button>
                        </td>
                        <td>
                          {Number(row.quantity) > 1 ? (
                            <div className="receipt-piece-prices">
                              {resizePieceCosts(row.pieceCosts, Number(row.quantity), row.unitCost).map(
                                (value, pieceIndex) => (
                                  <input
                                    key={pieceIndex}
                                    className="receipt-cell"
                                    maxLength={MONEY_INPUT_MAX_LEN}
                                    value={value}
                                    placeholder={t("field.pricePiece", { n: pieceIndex + 1 })}
                                    onChange={(event) => {
                                      const next = resizePieceCosts(
                                        row.pieceCosts,
                                        Number(row.quantity),
                                        row.unitCost,
                                      );
                                      next[pieceIndex] = limitMoneyDraft(event.target.value);
                                      patchRow(index, {
                                        pieceCosts: next,
                                        unitCost: pieceIndex === 0 ? next[pieceIndex] : row.unitCost,
                                      });
                                    }}
                                  />
                                ),
                              )}
                              <button
                                type="button"
                                className="receipt-mini-btn"
                                title={t("receipts.samePriceAll")}
                                onClick={() => {
                                  const qty = Number(row.quantity);
                                  const first = row.pieceCosts[0] || row.unitCost;
                                  patchRow(index, {
                                    unitCost: first,
                                    pieceCosts: Array.from({ length: qty }, () => first),
                                  });
                                }}
                              >
                                {t("receipts.samePriceShort")}
                              </button>
                            </div>
                          ) : (
                            <input
                              className="receipt-cell"
                              maxLength={MONEY_INPUT_MAX_LEN}
                              value={row.unitCost}
                              placeholder="199,99"
                              onChange={(event) => {
                                const next = limitMoneyDraft(event.target.value);
                                patchRow(index, { unitCost: next, pieceCosts: [next] });
                              }}
                            />
                          )}
                        </td>
                        <td>
                          <input
                            className="receipt-cell"
                            maxLength={MONEY_INPUT_MAX_LEN}
                            value={row.marketValue}
                            placeholder="—"
                            onChange={(event) =>
                              patchRow(index, { marketValue: limitMoneyDraft(event.target.value) })
                            }
                          />
                        </td>
                        <td>
                          <div className="receipt-row-actions">
                            <button
                              type="button"
                              className="receipt-mini-btn"
                              title={t("receipts.addPhotos")}
                              onClick={() => void pickRowPhotos(index)}
                            >
                              {row.photoPaths.length
                                ? t("receipts.photosPicked", { count: row.photoPaths.length })
                                : t("receipts.photosShort")}
                            </button>
                            {row.photoPaths.length ? (
                              <div className="receipt-preview-thumbs">
                                {row.photoPaths.map((path) => {
                                  const src = fileSrc(path);
                                  return (
                                    <button
                                      key={path}
                                      type="button"
                                      className="receipt-preview-thumb"
                                      title={t("docs.preview")}
                                      onClick={() => void previewPath(path)}
                                    >
                                      {src ? <img src={src} alt="" /> : path.split(/[/\\]/).pop()}
                                    </button>
                                  );
                                })}
                              </div>
                            ) : null}
                            {row.productType === "SET" ? (
                              <label className="receipt-mini-check" title={t("receipts.addMinifigs")}>
                                <input
                                  type="checkbox"
                                  checked={row.addMinifigs}
                                  onChange={(event) => patchRow(index, { addMinifigs: event.target.checked })}
                                />
                                {t("receipts.minifigsShort")}
                              </label>
                            ) : null}
                            <button
                              type="button"
                              className="receipt-mini-btn"
                              onClick={() =>
                                setGridRows((rows) => {
                                  const next = rows.filter((_, rowIndex) => rowIndex !== index);
                                  return next.length > 0 ? padGridRows(next) : defaultGridRows();
                                })
                              }
                            >
                              {t("receipts.removeLine")}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <button
                type="button"
                className="receipt-mini-btn receipt-add-row"
                disabled={!canAddGridRow()}
                title={canAddGridRow() ? undefined : t("receipts.addRowBlocked")}
                onClick={() => {
                  if (!canAddGridRow()) return;
                  setGridRows((rows) => [...rows, emptyGridRow()]);
                }}
              >
                {t("receipts.addRow")}
              </button>
            </div>
          ) : (
            <div className="receipt-grid-wrap">
              <table className="receipt-grid">
                <thead>
                  <tr>
                    <th>{t("field.sku")}</th>
                    <th>{t("field.name")}</th>
                    <th>{t("field.instance")}</th>
                    <th>{t("field.condition")}</th>
                    <th>{t("field.priceEach")}</th>
                  </tr>
                </thead>
                <tbody>
                  {editItems.map((item) => {
                    const locked = item.status !== "IN_STOCK" && item.status !== "RESERVED";
                    return (
                      <tr key={item.inventoryItemId}>
                        <td>{item.sku}</td>
                        <td>
                          {item.name}
                          {locked ? <div className="receipt-line-sub">{t("receipts.lineLocked")}</div> : null}
                        </td>
                        <td>
                          {item.instanceNumber || "—"}
                          <PurchaseDocMark
                            show={
                              !!docMarks &&
                              (docMarks.inventoryItemIds.includes(item.inventoryItemId) ||
                                (editingId != null && docMarks.purchaseIds.includes(editingId)))
                            }
                          />
                        </td>
                        <td>
                          {locked ? (
                            conditionDisplay(item.conditionLabel, t)
                          ) : (
                            <button
                              type="button"
                              className="receipt-condition-btn"
                              onClick={() =>
                                setConditionPick({
                                  scope: "edit",
                                  inventoryItemId: item.inventoryItemId,
                                })
                              }
                            >
                              {conditionDisplay(item.conditionLabel, t)}
                            </button>
                          )}
                        </td>
                        <td>
                          <input
                            className="receipt-cell"
                            maxLength={MONEY_INPUT_MAX_LEN}
                            value={item.price}
                            disabled={locked}
                            onChange={(event) => {
                              const next = limitMoneyDraft(event.target.value);
                              setEditItems((rows) =>
                                rows.map((row) =>
                                  row.inventoryItemId === item.inventoryItemId
                                    ? { ...row, price: next }
                                    : row,
                                ),
                              );
                            }}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : null}

        {formStep === 1 ? (
          <div className="receipt-step">
            {editingId == null ? (
              locations.length > 1 ? (
                <Field label={t("field.warehouse")}>
                  <select
                    className="app-input"
                    value={locationId}
                    onChange={(event) => setLocationId(event.target.value)}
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
                  <input className="app-input" value={locations[0]?.name ?? "—"} readOnly />
                </Field>
              )
            ) : (
              <Field label={t("field.warehouse")}>
                <input className="app-input" value={editLocationName ?? "—"} readOnly />
              </Field>
            )}
            <Field
              label={
                <>
                  {t("field.source")} <InfoHover text={t("receipts.sourceHint")} />
                </>
              }
            >
              <input
                className="app-input"
                value={vendor}
                list="receipt-shop-suggestions"
                onChange={(event) => setVendor(event.target.value)}
              />
              <datalist id="receipt-shop-suggestions">
                {shops.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </Field>
          </div>
        ) : null}

        {formStep === 2 ? (
          <div className="receipt-step receipt-confirm">
            <Field label={`${t("field.receiveDate")} *`}>
              <input
                className="app-input"
                type="date"
                value={purchaseDate}
                onChange={(event) => setPurchaseDate(event.target.value)}
                required
              />
            </Field>
            {editingId == null ? (
              <Field label={t("field.delivery")}>
                <input
                  className="app-input"
                  value={shippingCost}
                  maxLength={MONEY_INPUT_MAX_LEN}
                  onChange={(event) => setShippingCost(limitMoneyDraft(event.target.value))}
                  placeholder="0,00"
                />
              </Field>
            ) : null}
            <Field label={t("receipts.purchaseDoc")} className="receipt-field-span">
              <div className="receipt-inline-controls">
                <label className="receipt-mini-check">
                  <input
                    type="radio"
                    name="purchase-doc-kind"
                    checked={purchaseDocKind === "invoice"}
                    onChange={() => setPurchaseDocKind("invoice")}
                  />
                  {t("receipts.docInvoice")}
                </label>
                <label className="receipt-mini-check">
                  <input
                    type="radio"
                    name="purchase-doc-kind"
                    checked={purchaseDocKind === "receipt"}
                    onChange={() => setPurchaseDocKind("receipt")}
                  />
                  {t("receipts.docReceipt")}
                </label>
                <button type="button" className="receipt-mini-btn" onClick={() => void onPickPurchaseDoc()}>
                  {t("receipts.purchaseDocPick")}
                </button>
                <span className="app-muted text-xs">
                  {purchaseDocPath ? purchaseDocPath.split(/[/\\]/).pop() : t("receipts.purchaseDocNone")}
                </span>
                {purchaseDocPath ? (
                  <button
                    type="button"
                    className="receipt-mini-btn"
                    onClick={() => void previewPath(purchaseDocPath)}
                  >
                    {t("docs.preview")}
                  </button>
                ) : null}
              </div>
              {purchaseDocPath && fileSrc(purchaseDocPath) && /\.(jpe?g|jfif|png|webp|gif|bmp|svg|avif|ico)$/i.test(purchaseDocPath) ? (
                <button
                  type="button"
                  className="receipt-preview-thumb"
                  title={t("docs.preview")}
                  onClick={() => void previewPath(purchaseDocPath)}
                >
                  <img src={fileSrc(purchaseDocPath)!} alt="" />
                </button>
              ) : null}
              {savedDocs.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  className="receipt-mini-btn"
                  onClick={() => void previewSavedDoc(row.id)}
                >
                  {t("docs.preview")}: {row.originalName ?? row.filePath}
                </button>
              ))}
            </Field>
            {editingId == null ? (
              <Field label={t("field.photos")}>
                <div className="receipt-inline-controls">
                  <button type="button" className="receipt-mini-btn" onClick={() => void onPickPhotos()}>
                    {t("receipts.addPhotos")}
                  </button>
                  <span className="app-muted text-xs">
                    {photoPaths.length
                      ? t("receipts.photosPicked", { count: photoPaths.length })
                      : t("common.noPhotos")}
                  </span>
                </div>
                {photoPaths.length ? (
                  <div className="receipt-preview-thumbs">
                    {photoPaths.map((path) => {
                      const src = fileSrc(path);
                      return (
                        <button
                          key={path}
                          type="button"
                          className="receipt-preview-thumb"
                          title={t("docs.preview")}
                          onClick={() => void previewPath(path)}
                        >
                          {src ? <img src={src} alt="" /> : path.split(/[/\\]/).pop()}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </Field>
            ) : null}
            <Field label={t("field.notes")} className="receipt-field-span">
              <textarea
                className="app-input"
                rows={2}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </Field>
            {editingId == null ? (
              <>
                <label className="receipt-mini-check">
                  <input
                    type="checkbox"
                    checked={receivedFree}
                    onChange={(event) => setReceivedFree(event.target.checked)}
                  />
                  {t("field.receivedFree")}
                </label>
                {gridRows.some((row) => row.productType === "SET" && row.sku.trim()) ? (
                  <label className="receipt-mini-check">
                    <input
                      type="checkbox"
                      checked={addMinifigs}
                      onChange={(event) => setAddMinifigs(event.target.checked)}
                    />
                    <span>{t("receipts.addMinifigs")}</span>
                  </label>
                ) : null}
                <label className="receipt-mini-check">
                  <input
                    type="checkbox"
                    checked={fetchPhotos}
                    onChange={(event) => setFetchPhotos(event.target.checked)}
                  />
                  <span>{t("receipts.fetchPhotos")}</span>
                </label>
                <div className="receipt-field-span">
                  <ShippingPreview
                    quantity={String(
                      gridRows.reduce((sum, row) => {
                        const qty = Number(row.quantity);
                        return Number.isInteger(qty) && qty > 0 ? sum + qty : sum;
                      }, 0) || 1,
                    )}
                    pieceCosts={gridRows.flatMap((row) => {
                      const qty = Number(row.quantity);
                      if (!Number.isInteger(qty) || qty <= 0) return [row.unitCost];
                      return qty > 1 ? resizePieceCosts(row.pieceCosts, qty, row.unitCost) : [row.unitCost];
                    })}
                    shippingCost={shippingCost}
                  />
                </div>
              </>
            ) : null}
            <div className="receipt-field-span receipt-price-guides">
              <p className="receipt-line-title">{t("receipts.priceGuides")}</p>
              {priceGuidesBusy ? (
                <p className="app-muted text-sm">{t("receipts.priceGuideLoading")}</p>
              ) : priceGuides.length === 0 ? (
                <p className="app-muted text-sm">{t("receipts.priceGuideNone")}</p>
              ) : (
                priceGuides.map((row) => (
                  <div key={`${row.sku}-${row.conditionLabel}`} className="receipt-price-guide">
                    <p className="font-medium">
                      {row.sku}
                      {row.name ? ` · ${row.name}` : ""}
                      {row.conditionLabel ? ` · ${conditionDisplay(row.conditionLabel, t)}` : ""}
                    </p>
                    {(row.guides?.sources ?? []).map((source) => {
                      const sourceName =
                        source.source === "brickowl"
                          ? t("receipts.priceGuideSourceBo")
                          : t("receipts.priceGuideSourceBl");
                      const used = source.newOrUsed === "U";
                      return (
                        <div key={source.source} className="receipt-price-guide-source">
                          <p className="font-medium">{sourceName}</p>
                          {!source.connected ? (
                            <p className="app-muted text-sm">
                              {t("receipts.priceGuideMissingAccount", { source: sourceName })}
                            </p>
                          ) : source.minGrosze == null &&
                            source.avgGrosze == null &&
                            source.maxGrosze == null ? (
                            <p className="app-muted text-sm">{t("receipts.priceGuideNone")}</p>
                          ) : (
                            <p className="text-sm">
                              {t("receipts.priceGuideMin")}{" "}
                              {source.minGrosze != null ? format(source.minGrosze) : "—"}
                              {" · "}
                              {t("receipts.priceGuideAvg")}{" "}
                              {source.avgGrosze != null ? format(source.avgGrosze) : "—"}
                              {" · "}
                              {t("receipts.priceGuideMax")}{" "}
                              {source.maxGrosze != null ? format(source.maxGrosze) : "—"}
                            </p>
                          )}
                          <p className="app-muted text-sm">
                            {t("receipts.priceGuidePeriod", { months: source.periodMonths })}
                          </p>
                          <p className="app-muted text-sm">
                            {used
                              ? t("receipts.priceGuideMatchUsed")
                              : t("receipts.priceGuideMatchNew")}
                          </p>
                        </div>
                      );
                    })}
                    {row.marketValue.trim() ? (
                      <p className="text-sm">
                        {t("receipts.priceGuideForm", { value: row.marketValue })}
                      </p>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          </div>
        ) : null}

        <div className="receipt-sheet-actions">
          <button
            type="button"
            className="app-btn app-btn-danger"
            onClick={() => void onCancelReceipt()}
          >
            {t("common.cancel")}
          </button>
          {formStep > 0 ? (
            <button type="button" className="app-btn app-btn-secondary" onClick={() => setFormStep((step) => step - 1)}>
              {t("common.back")}
            </button>
          ) : null}
          {editingId == null ? (
            <button
              type="button"
              className="app-btn app-btn-secondary"
              disabled={saving}
              onClick={() => {
                draftPayloadRef.current = currentDraft();
                void persistDraft().then(() => {
                  rememberDraftId(null);
                  resetForm();
                  setFormOpen(false);
                  setListTab("drafts");
                  setMessage(t("receipts.draftSaved"));
                });
              }}
            >
              {t("receipts.saveLater")}
            </button>
          ) : null}
          {formStep < 2 ? (
            <button
              key="receipt-next"
              type="button"
              className="app-btn app-btn-primary ml-auto"
              onClick={goNext}
            >
              {t("common.next")}
            </button>
          ) : (
            <button
              key="receipt-submit"
              type="submit"
              disabled={saving || (editingId == null && locations.length === 0)}
              className="app-btn app-btn-primary ml-auto"
            >
              {editingId != null ? t("common.save") : t("receipts.addStock")}
            </button>
          )}
        </div>
      </form>
        ) : null}
      </div>

      {filePreview ? <FilePreview file={filePreview} onClose={() => setFilePreview(null)} /> : null}

      {detail ? (
        <PaperPreview
          title={receiptPrintInput(detail, t, format, docMarks).title}
          html={purchasePreviewHtml(detail, t, format, docMarks)}
          printLabel={t("receipts.print")}
          onPrint={() => printPurchasePreview(detail, t, format, docMarks)}
          onClose={() => setDetail(null)}
        />
      ) : null}

      <section className="app-card overflow-hidden">
        <div className="receipt-list-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={listTab === "history"}
            className={listTab === "history" ? "is-active" : ""}
            onClick={() => setListTab("history")}
          >
            {t("receipts.history")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={listTab === "drafts"}
            className={listTab === "drafts" ? "is-active" : ""}
            onClick={() => setListTab("drafts")}
          >
            {drafts.length > 0
              ? `${t("receipts.draftTitle")} (${drafts.length})`
              : t("receipts.draftTitle")}
          </button>
        </div>
        {listTab === "history" ? (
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
                    {docMarks?.purchaseIds.includes(row.id) ? (
                      <button
                        type="button"
                        className="text-[var(--accent)] hover:underline"
                        onClick={() => void previewPurchaseDocs(row.id)}
                      >
                        {t("receipts.purchaseDoc")}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="text-[var(--accent)] hover:underline"
                      onClick={() =>
                        void getPurchase(row.id)
                          .then((purchase) => printPurchasePreview(purchase, t, format, docMarks))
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
                    <button
                      type="button"
                      className="text-[var(--danger)] hover:underline"
                      onClick={() => void onDeleteReceipt(row.id, receiptDocLabel(row.orderNumber, row.id))}
                    >
                      {t("common.delete")}
                    </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        ) : (
          <div>
            {drafts.length === 0 ? (
              <p className="app-muted px-4 py-3 text-sm">{t("receipts.draftEmpty")}</p>
            ) : (
              <table className="app-table receipt-draft-table">
                <thead>
                  <tr>
                    <th>{t("field.name")}</th>
                    <th>{t("receipts.draftSavedAt")}</th>
                    <th>{t("field.source")}</th>
                    <th>{t("field.qty")}</th>
                    <th>{t("field.actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {drafts.map((row) => {
                    const stats = receiptDraftStats(row.draft);
                    return (
                      <tr key={row.id}>
                        <td className="font-medium">
                          {receiptDraftLabel(row.draft) || t("receipts.draftUntitled")}
                        </td>
                        <td>{formatDateTime(row.savedAt)}</td>
                        <td>{row.draft.vendor.trim() || "—"}</td>
                        <td>{stats.qty || "—"}</td>
                        <td>
                          <div className="receipt-draft-actions">
                            <button
                              type="button"
                              className="text-[var(--accent)] hover:underline"
                              onClick={() => {
                                applyDraft(row.draft);
                                rememberDraftId(row.id);
                                setFormOpen(true);
                                setError(null);
                              }}
                            >
                              {t("receipts.draftOpen")}
                            </button>
                            <button
                              type="button"
                              className="text-[var(--danger)] hover:underline"
                              onClick={() => {
                                void deleteReceiptDraft(row.id).then(() => {
                                  if (activeDraftId === row.id) {
                                    resetForm();
                                    setFormOpen(false);
                                    rememberDraftId(null);
                                  }
                                  void refreshDrafts();
                                });
                              }}
                            >
                              {t("common.delete")}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}
      </section>
      {conditionPick
        ? createPortal(
            <div
              className="paper-overlay"
              role="dialog"
              aria-modal="true"
              aria-label={t("field.condition")}
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) setConditionPick(null);
              }}
            >
              <div className="confirm-dialog">
                <button
                  type="button"
                  className="receipt-dialog-close"
                  aria-label={t("common.close")}
                  onClick={() => setConditionPick(null)}
                >
                  ×
                </button>
                <h2 className="confirm-title">{t("field.condition")}</h2>
                <div className="receipt-condition-dialog">
                  <ConditionSelect
                    value={
                      conditionPick.scope === "row"
                        ? (gridRows[conditionPick.index]?.conditionLabel ?? "")
                        : (editItems.find((item) => item.inventoryItemId === conditionPick.inventoryItemId)
                            ?.conditionLabel ?? "")
                    }
                    onChange={(value) => {
                      if (conditionPick.scope === "row") {
                        patchRow(conditionPick.index, { conditionLabel: value });
                        return;
                      }
                      setEditItems((rows) =>
                        rows.map((row) =>
                          row.inventoryItemId === conditionPick.inventoryItemId
                            ? { ...row, conditionLabel: value }
                            : row,
                        ),
                      );
                    }}
                  />
                </div>
                <button
                  type="button"
                  className="app-btn app-btn-primary"
                  onClick={() => setConditionPick(null)}
                >
                  {t("common.ok")}
                </button>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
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
  docMarks: PurchaseDocMarks | null = null,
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
      instance: `${item.instanceNumber || "—"}${
        docMarks &&
        (docMarks.purchaseIds.includes(detail.purchase.id) ||
          docMarks.inventoryItemIds.includes(item.inventoryItemId))
          ? " V"
          : ""
      }`,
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
  docMarks: PurchaseDocMarks | null = null,
): string {
  const title = receiptPrintInput(detail, t, format, docMarks).title;
  if (isCsvPurchase(detail.purchase.orderNumber)) {
    return csvImportDocumentHtml(detail, title, t, format, purchaseImages(detail));
  }
  return receiptDocumentHtml(receiptPrintInput(detail, t, format, docMarks));
}

function printPurchasePreview(
  detail: PurchaseDetail,
  t: (key: MessageKey, vars?: Record<string, string | number>) => string,
  format: (grosze: number) => string,
  docMarks: PurchaseDocMarks | null = null,
): void {
  if (isCsvPurchase(detail.purchase.orderNumber)) {
    const title = receiptPrintInput(detail, t, format, docMarks).title;
    printHtmlDocument(title, csvImportDocumentBody(detail, title, t, format, purchaseImages(detail)));
    return;
  }
  printReceiptDocument(receiptPrintInput(detail, t, format, docMarks));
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

function Field({
  label,
  children,
  className,
}: {
  label: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`receipt-field flex flex-col gap-1 text-sm${className ? ` ${className}` : ""}`}>
      <span className="receipt-field-label">{label}</span>
      {children}
    </label>
  );
}
