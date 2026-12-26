import { useCallback, useEffect, useState } from "react";
import { SortTh, useClientSort } from "../../components/SortTh";
import { createPortal } from "react-dom";
import { InstanceAppLink } from "../../components/InstanceAppLink";
import { NameWarehouseLink } from "../../components/NameWarehouseLink";
import { useConfirm } from "../../components/ConfirmDialog";
import { PageBar } from "../../components/PageBar";
import { StatusOk } from "../../components/StatusOk";
import { useI18n } from "../../i18n";
import { useMoney } from "../../lib/CurrencyProvider";
import { errorMessage } from "../../lib/api";
import { useDataReload } from "../../lib/dataEvents";
import { listCsvImports, undoCsvImport } from "../../lib/importApi";
import {
  EMPTY_SELLER,
  getSellerProfile,
  listPriceCorrections,
  type PriceChangeLine,
  type PriceCorrectionDoc,
} from "../../lib/settingsApi";
import { formatDate } from "../../lib/date";
import { getPurchase } from "../../lib/purchasesApi";
import { listStockMovements } from "../../lib/reportsApi";
import { getSale } from "../../lib/salesApi";
import { formatPostalAddress } from "../../lib/address";
import { printHtmlDocument, escapeHtml, htmlDocument } from "../../lib/printDoc";
import { receiptDocumentHtml, printReceiptDocument } from "../receipts/printReceipt";
import { printWarehouseIssue, wzDocumentHtml } from "../sales/printWz";
import { printStocktake, stocktakeDocumentHtml } from "../stocktake/printStocktake";
import { PaperPreview } from "../../components/PaperPreview";
import { getStocktake, type StocktakeDetail } from "../../lib/stocktakeApi";
import type { PurchaseDetail } from "../../types/purchase";
import type { SaleDetail } from "../../types/sale";
import { pageSlice, useFitPage } from "../../lib/useFitPage";
import type { CsvImportSummary } from "../../types/import";
import { statusLabelKeyFromRaw } from "../../types/inventory";
import {
  isOrdinaryAdjustment,
  isPriceAdjustment,
  isStocktakeMove,
  mmLabel,
  movementDocLabel,
  movementTypeLabelKey,
  type StockMovementRow,
} from "../../types/reports";

export function HistoryPage() {
  const { t } = useI18n();
  const { format } = useMoney();
  const { confirm, dialog } = useConfirm();
  const [rows, setRows] = useState<StockMovementRow[]>([]);
  const [csvImports, setCsvImports] = useState<CsvImportSummary[]>([]);
  const [priceDocs, setPriceDocs] = useState<PriceCorrectionDoc[]>([]);
  const [priceDoc, setPriceDoc] = useState<PriceCorrectionDoc | null>(null);
  const historySort = useClientSort<{
    at: string;
    label: string;
    instance: string;
    status: string;
    note: string;
    line: unknown;
  }>();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [csvPreview, setCsvPreview] = useState<{
    purchaseId: number;
    order: string;
    count: number;
    rows: StockMovementRow[];
  } | null>(null);
  const [csvItem, setCsvItem] = useState<StockMovementRow | null>(null);
  const [docPreview, setDocPreview] = useState<{
    label: string;
    rows: StockMovementRow[];
    stocktake: StocktakeDetail | null;
    purchase: PurchaseDetail | null;
    sale: SaleDetail | null;
  } | null>(null);
  const [docHtml, setDocHtml] = useState("");
  const [docType, setDocType] = useState("");
  const [page, setPage] = useState(0);
  const { ref: tableRef, pageSize } = useFitPage(0, 40);

  const load = useCallback(async () => {
    try {
      const [data, imports, docs] = await Promise.all([
        listStockMovements(300),
        listCsvImports(),
        listPriceCorrections().catch(() => [] as PriceCorrectionDoc[]),
      ]);
      setRows(data);
      setCsvImports(imports);
      setPriceDocs(docs);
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
    if (!docPreview) {
      setDocHtml("");
      return;
    }
    let alive = true;
    void historyDocHtml(docPreview, t, format).then((html) => {
      if (alive) setDocHtml(html);
    });
    return () => {
      alive = false;
    };
  }, [docPreview, t, format]);

  function movementLabel(row: StockMovementRow, mmSide?: "plus" | "minus"): string {
    const doc = movementDocLabel(row);
    if (row.movementType === "PURCHASE") return doc ?? t("move.pz");
    if (row.movementType === "LOCATION_CHANGE") {
      const path = mmLabel(row.fromLocationName, row.toLocationName);
      const head = doc ?? t("field.mm");
      if (mmSide === "minus") return `${head} · ${t("field.mmMinus")} · ${path}`;
      if (mmSide === "plus") return `${head} · ${t("field.mmPlus")} · ${path}`;
      return `${head} · ${path}`;
    }
    if (isPriceAdjustment(row)) return t("move.priceAdjust");
    if (isStocktakeMove(row)) return doc ?? t("move.stocktake");
    if (isOrdinaryAdjustment(row)) return doc ? `${doc} · ${t("move.adjust")}` : t("move.adjust");
    if (row.movementType === "SALE") return doc ?? t("move.sale");
    const key = movementTypeLabelKey(row.movementType);
    return key ? t(key) : row.movementType;
  }

  function statusLabel(status: string | null): string {
    if (!status) return "—";
    const key = statusLabelKeyFromRaw(status);
    return key ? t(key) : status;
  }

  async function onDeleteCsvImport(purchaseId: number) {
    const ok = await confirm({
      title: t("history.deleteImport"),
      message: t("confirm.deleteImportMsg", { id: purchaseId }),
      confirmLabel: t("history.deleteImportBtn"),
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const undo = await undoCsvImport(purchaseId);
      setMessage(
        t("msg.importCsvUndone", {
          id: purchaseId,
          items: undo.itemsRemoved,
          products: undo.productsRemoved,
        }),
      );
      setError(null);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const importIds = new Set(csvImports.map((item) => item.purchaseId));
  const csvGroups = new Map<number, StockMovementRow[]>();
  const plainRows: StockMovementRow[] = [];
  for (const row of rows) {
    const importId =
      row.referenceType === "purchase" && row.referenceId != null && importIds.has(row.referenceId)
        ? row.referenceId
        : row.isCsvImport && row.referenceId != null
          ? row.referenceId
          : null;
    if (importId != null) {
      const group = csvGroups.get(importId) ?? [];
      group.push(row);
      csvGroups.set(importId, group);
      continue;
    }
    // Stary szum z tworzenia egzemplarza — nie pokazuj w logu.
    if (
      row.movementType === "LOCATION_CHANGE" &&
      (row.note ?? "").includes("przypisanie lokalizacji przy utworzeniu")
    ) {
      continue;
    }
    plainRows.push(row);
  }

  function documentKey(row: StockMovementRow): string | null {
    if (row.referenceType && row.referenceId != null) {
      return `${row.referenceType}:${row.referenceId}`;
    }
    if (row.movementType === "LOCATION_CHANGE") {
      const doc = movementDocLabel(row);
      if (doc) return `mm:${doc}`;
    }
    return null;
  }

  const docGroups = new Map<string, StockMovementRow[]>();
  const singles: StockMovementRow[] = [];
  for (const row of plainRows) {
    const key = documentKey(row);
    if (!key) {
      singles.push(row);
      continue;
    }
    const group = docGroups.get(key) ?? [];
    group.push(row);
    docGroups.set(key, group);
  }

  type LogLine =
    | { kind: "row"; at: string; row: StockMovementRow; mmSide?: "plus" | "minus" }
    | {
        kind: "doc";
        at: string;
        key: string;
        label: string;
        rows: StockMovementRow[];
      }
    | {
        kind: "csv";
        at: string;
        purchaseId: number;
        order: string;
        count: number;
        rows: StockMovementRow[];
      };

  const lines: LogLine[] = [
    ...singles.map((row) => ({ kind: "row" as const, at: row.createdAt, row })),
    ...[...docGroups.entries()].map(([key, group]) => ({
      kind: "doc" as const,
      at: group[0]?.createdAt ?? "",
      key,
      label: group[0] ? movementLabel(group[0]) : key,
      rows: group,
    })),
    ...[...csvGroups.entries()].map(([purchaseId, group]) => {
      const summary = csvImports.find((item) => item.purchaseId === purchaseId);
      return {
        kind: "csv" as const,
        at: group[0]?.createdAt ?? summary?.purchaseDate ?? "",
        purchaseId,
        order: summary?.orderNumber ?? `#${purchaseId}`,
        count: summary?.itemsCount ?? group.length,
        rows: group,
      };
    }),
  ];
  for (const summary of csvImports) {
    if (csvGroups.has(summary.purchaseId)) continue;
    lines.push({
      kind: "csv",
      at: summary.purchaseDate,
      purchaseId: summary.purchaseId,
      order: summary.orderNumber,
      count: summary.itemsCount,
      rows: [],
    });
  }
  lines.sort((a, b) => b.at.localeCompare(a.at) || b.kind.localeCompare(a.kind));

  function lineDocTypes(line: LogLine): string[] {
    if (line.kind === "csv") return ["csv"];
    const row = line.kind === "doc" ? line.rows[0] : line.row;
    if (!row) return ["other"];
    if (line.kind === "row" && line.mmSide === "minus") return ["minus"];
    if (line.kind === "row" && line.mmSide === "plus") return ["plus"];
    if (row.movementType === "PURCHASE") return ["pz"];
    if (row.movementType === "LOCATION_CHANGE") return ["plus", "minus"];
    if (row.movementType === "SALE") return ["sale"];
    if (isStocktakeMove(row)) return ["stocktake"];
    if (isPriceAdjustment(row)) return ["price"];
    if (isOrdinaryAdjustment(row)) return ["adjust"];
    return ["other"];
  }

  const visible = docType ? lines.filter((line) => lineDocTypes(line).includes(docType)) : lines;
  const sortedLines = historySort
    .apply(
      visible.map((line) => ({
        at: line.at,
        label:
          line.kind === "csv" ? line.order : line.kind === "doc" ? line.label : movementLabel(line.row, line.mmSide),
        instance:
          line.kind === "csv"
            ? String(line.count)
            : line.kind === "doc"
              ? String(line.rows.length)
              : line.row.instanceNumber,
        status:
          line.kind === "row" ? (line.row.toStatus ?? line.row.fromStatus ?? "") : line.kind,
        note:
          line.kind === "csv"
            ? line.order
            : line.kind === "doc"
              ? line.label
              : (line.row.note ?? ""),
        line,
      })),
      (row, key) => (row as Record<string, string>)[key] ?? row.at,
    )
    .map((row) => row.line) as typeof visible;
  const paged = pageSlice(sortedLines, page, pageSize);

  useEffect(() => {
    setPage(0);
  }, [docType]);

  useEffect(() => {
    if (page !== paged.page) setPage(paged.page);
  }, [page, paged.page]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      {dialog}
      {error ? <p className="app-error">{error}</p> : null}
      <StatusOk text={message} onClose={() => setMessage(null)} />

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["", t("history.docAll")],
            ["pz", t("move.pz")],
            ["minus", t("field.mmMinus")],
            ["plus", t("field.mmPlus")],
            ["sale", t("move.sale")],
            ["adjust", t("move.adjust")],
            ["stocktake", t("move.stocktake")],
            ["price", t("move.priceAdjust")],
            ["csv", "CSV"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value || "all"}
            type="button"
            className={docType === value ? "app-btn app-btn-primary" : "app-btn app-btn-secondary"}
            onClick={() => setDocType(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {priceDocs.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">{t("history.priceDocs")}</span>
          {priceDocs.map((doc) => (
            <button
              key={doc.id}
              type="button"
              className="app-btn app-btn-secondary"
              onClick={() => setPriceDoc(doc)}
            >
              {doc.docNumber.replace(/^KC\s+/i, `${t("move.priceAdjust")} `)}
            </button>
          ))}
        </div>
      ) : null}
      {priceDoc
        ? createPortal(
            <div className="confirm-root" role="presentation">
              <button type="button" className="confirm-backdrop" onClick={() => setPriceDoc(null)} />
              <div className="confirm-dialog" role="dialog" style={{ width: "min(40rem, 92vw)" }}>
                <div className="flex items-start justify-between gap-3">
                  <h3 className="confirm-title">
                    {priceDoc.docNumber.replace(/^KC\s+/i, `${t("move.priceAdjust")} `)}
                  </h3>
                  <button
                    type="button"
                    className="app-btn app-btn-secondary"
                    onClick={() => {
                      const lines = (JSON.parse(priceDoc.linesJson) as PriceChangeLine[])
                        .map(
                          (line) =>
                            `<tr><td>${escapeHtml(line.sku)}</td><td>${escapeHtml(line.name)}</td><td>${escapeHtml(line.source)}</td><td>${escapeHtml(line.beforeGrosze != null ? format(line.beforeGrosze) : "—")}</td><td>${escapeHtml(line.afterGrosze != null ? format(line.afterGrosze) : "—")}</td></tr>`,
                        )
                        .join("");
                      printHtmlDocument(
                        priceDoc.docNumber,
                        `<h1>${escapeHtml(priceDoc.docNumber)}</h1>
                        <table>
                          <thead><tr><th>SKU</th><th>${escapeHtml(t("field.name"))}</th><th>${escapeHtml(t("reports.priceSource"))}</th><th>${escapeHtml(t("history.priceBefore"))}</th><th>${escapeHtml(t("history.priceAfter"))}</th></tr></thead>
                          <tbody>${lines}</tbody>
                        </table>`,
                      );
                    }}
                  >
                    {t("docs.print")}
                  </button>
                </div>
                <div className="app-table-wrap max-h-80 overflow-auto">
                  <table className="app-table">
                    <thead>
                      <tr>
                        <th>SKU</th>
                        <th>{t("field.name")}</th>
                        <th>{t("history.priceBefore")}</th>
                        <th>{t("history.priceAfter")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(JSON.parse(priceDoc.linesJson) as PriceChangeLine[]).map((line, index) => (
                        <tr key={`${line.sku}-${line.source}-${index}`}>
                          <td>
                            {line.sku}
                            <div className="app-muted text-xs">{line.source}</div>
                          </td>
                          <td>{line.name}</td>
                          <td>
                            {line.beforeGrosze != null ? format(line.beforeGrosze) : "—"}
                            {line.beforeMinGrosze != null
                              ? ` · ${t("price.minOffer")} ${format(line.beforeMinGrosze)}`
                              : ""}
                          </td>
                          <td>
                            {line.afterGrosze != null ? format(line.afterGrosze) : "—"}
                            {line.afterMinGrosze != null
                              ? ` · ${t("price.minOffer")} ${format(line.afterMinGrosze)}`
                              : ""}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button type="button" className="app-btn app-btn-secondary" onClick={() => setPriceDoc(null)}>
                  {t("common.close")}
                </button>
              </div>
            </div>,
            document.body,
          )
        : null}

      <div ref={tableRef} className="app-table-wrap app-table-fit">
        <table className="app-table">
          <thead>
            <tr>
              {(
                [
                  ["at", t("field.time")],
                  ["label", t("field.movementType")],
                  ["instance", t("field.instance")],
                  ["status", t("field.status")],
                  ["note", t("field.note")],
                ] as const
              ).map(([key, label]) => (
                <SortTh
                  key={key}
                  label={label}
                  hint={t("field.sortHint")}
                  active={historySort.spec?.key === key}
                  onClick={() => historySort.toggle(key)}
                />
              ))}
              <th className="px-3 py-2 font-medium">{t("field.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="app-muted px-3 py-4">
                  {t("common.loading")}
                </td>
              </tr>
            ) : visible.length === 0 ? (
              <tr>
                <td colSpan={6} className="app-muted px-3 py-4">
                  {t("common.noMoves")}
                </td>
              </tr>
            ) : (
              paged.rows.flatMap((line) => {
                if (line.kind === "doc") {
                  return [
                    <tr
                      key={`doc-${line.key}`}
                      className="cursor-pointer hover:bg-[var(--surface-2)]"
                      onClick={() => {
                        const first = line.rows[0];
                        if (first && isStocktakeMove(first) && first.referenceId != null) {
                          void getStocktake(first.referenceId)
                            .then((stocktake) =>
                              setDocPreview({
                                label: line.label,
                                rows: line.rows,
                                stocktake,
                                purchase: null,
                                sale: null,
                              }),
                            )
                            .catch((err) => setError(errorMessage(err)));
                          return;
                        }
                        if (first?.referenceType === "purchase" && first.referenceId != null) {
                          void getPurchase(first.referenceId)
                            .then((purchase) =>
                              setDocPreview({
                                label: line.label,
                                rows: line.rows,
                                stocktake: null,
                                purchase,
                                sale: null,
                              }),
                            )
                            .catch((err) => setError(errorMessage(err)));
                          return;
                        }
                        if (
                          first?.referenceId != null &&
                          (first.referenceType === "sale" ||
                            first.referenceType === "sale_undo" ||
                            first.referenceType === "sale_edit")
                        ) {
                          void getSale(first.referenceId)
                            .then((sale) =>
                              setDocPreview({
                                label: line.label,
                                rows: line.rows,
                                stocktake: null,
                                purchase: null,
                                sale,
                              }),
                            )
                            .catch((err) => setError(errorMessage(err)));
                          return;
                        }
                        setDocPreview({
                          label: line.label,
                          rows: line.rows,
                          stocktake: null,
                          purchase: null,
                          sale: null,
                        });
                      }}
                    >
                      <td className="px-3 py-2 whitespace-nowrap">{formatTimestamp(line.at)}</td>
                      <td className="px-3 py-2">{line.label}</td>
                      <td className="px-3 py-2">{t("history.docLines", { count: line.rows.length })}</td>
                      <td className="px-3 py-2">—</td>
                      <td className="px-3 py-2">{line.rows[0]?.note ?? "—"}</td>
                      <td className="px-3 py-2">
                        <button type="button" className="text-[var(--accent)] hover:underline">
                          {t("receipts.preview")}
                        </button>
                      </td>
                    </tr>,
                  ];
                }
                if (line.kind === "csv") {
                  const open = csvPreview?.purchaseId === line.purchaseId;
                  return [
                    <tr key={`csv-${line.purchaseId}`}>
                      <td className="px-3 py-2 whitespace-nowrap">{formatTimestamp(line.at)}</td>
                      <td className="px-3 py-2">CSV</td>
                      <td className="px-3 py-2">—</td>
                      <td className="px-3 py-2">—</td>
                      <td className="px-3 py-2">
                        {t("history.csvEntry", { count: line.count, order: line.order })}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            className="text-[var(--accent)] hover:underline"
                            onClick={() => {
                              if (open) {
                                setCsvPreview(null);
                                setCsvItem(null);
                                return;
                              }
                              setCsvItem(null);
                              setCsvPreview({
                                purchaseId: line.purchaseId,
                                order: line.order,
                                count: line.count,
                                rows: line.rows,
                              });
                            }}
                          >
                            {open ? t("common.close") : t("receipts.preview")}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            className="text-[var(--danger)] hover:underline disabled:opacity-40"
                            onClick={() => void onDeleteCsvImport(line.purchaseId)}
                          >
                            {t("history.deleteImport")}
                          </button>
                        </div>
                      </td>
                    </tr>,
                  ];
                }
                const row = line.row;
                return [
                  <tr
                    key={`${row.id}-${line.mmSide ?? "row"}`}
                    className="cursor-pointer hover:bg-[var(--surface-2)]"
                    onClick={() =>
                      setDocPreview({
                        label: movementLabel(row, line.mmSide),
                        rows: [row],
                        stocktake: null,
                        purchase: null,
                        sale: null,
                      })
                    }
                  >
                    <td className="px-3 py-2 whitespace-nowrap">{formatTimestamp(row.createdAt)}</td>
                    <td className="px-3 py-2">{movementLabel(row, line.mmSide)}</td>
                    <td className="px-3 py-2">
                      {row.instanceNumber || "—"} · {row.productName} ({row.productSku})
                    </td>
                    <td className="px-3 py-2">
                      {statusLabel(row.fromStatus)} → {statusLabel(row.toStatus)}
                    </td>
                    <td className="px-3 py-2">{row.note ?? "—"}</td>
                    <td className="px-3 py-2">
                      <button type="button" className="text-[var(--accent)] hover:underline">
                        {t("receipts.preview")}
                      </button>
                    </td>
                  </tr>,
                ];
              })
            )}
          </tbody>
        </table>
      </div>
      <PageBar page={paged.page} pages={paged.pages} total={visible.length} onPage={setPage} />
      {csvPreview
        ? createPortal(
            <div className="confirm-root" role="presentation">
              <button
                type="button"
                className="confirm-backdrop"
                aria-label={t("common.close")}
                onClick={() => {
                  setCsvPreview(null);
                  setCsvItem(null);
                }}
              />
              <div className="confirm-dialog receipt-preview" role="dialog" aria-modal="true">
                <div className="receipt-preview-product">
                  {csvItem ? (
                    <>
                      <button
                        type="button"
                        className="app-muted self-start hover:underline"
                        onClick={() => setCsvItem(null)}
                      >
                        ← {t("receipts.backToList")}
                      </button>
                      <p className="text-lg font-semibold">
                        <NameWarehouseLink inventoryItemId={csvItem.inventoryItemId} sku={csvItem.productSku}>
                          {csvItem.productName}
                        </NameWarehouseLink>
                      </p>
                      <p className="text-sm">
                        <InstanceAppLink inventoryItemId={csvItem.inventoryItemId}>
                          {csvItem.instanceNumber}
                        </InstanceAppLink>
                        {" · "}
                        {csvItem.productSku}
                      </p>
                      <p className="app-muted text-sm">
                        {statusLabel(csvItem.fromStatus)} → {statusLabel(csvItem.toStatus)}
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="font-semibold tracking-tight">
                          {t("history.csvEntry", {
                            count: csvPreview.count,
                            order: csvPreview.order,
                          })}
                        </h3>
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            className="app-btn app-btn-secondary"
                            onClick={() =>
                              void printHistoryDoc(
                                {
                                  label: t("history.csvEntry", {
                                    count: csvPreview.count,
                                    order: csvPreview.order,
                                  }),
                                  rows: csvPreview.rows,
                                  stocktake: null,
                                  purchase: null,
                                  sale: null,
                                },
                                t,
                                format,
                              )
                            }
                          >
                            {t("docs.print")}
                          </button>
                          <button
                            type="button"
                            className="app-muted hover:underline"
                            onClick={() => {
                              setCsvPreview(null);
                              setCsvItem(null);
                            }}
                          >
                            {t("common.close")}
                          </button>
                        </div>
                      </div>
                      <div className="app-table-wrap">
                        <table className="app-table">
                          <thead>
                            <tr>
                              <th>{t("field.instance")}</th>
                              <th>{t("field.sku")}</th>
                              <th>{t("field.name")}</th>
                              <th>{t("field.status")}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {csvPreview.rows.length === 0 ? (
                              <tr>
                                <td colSpan={4} className="app-muted">
                                  {t("common.empty")}
                                </td>
                              </tr>
                            ) : (
                              csvPreview.rows.map((row) => (
                                <tr
                                  key={row.id}
                                  className="cursor-pointer hover:bg-[var(--surface-2)]"
                                  onClick={() => setCsvItem(row)}
                                >
                                  <td>{row.instanceNumber}</td>
                                  <td>{row.productSku}</td>
                                  <td>{row.productName}</td>
                                  <td>
                                    {statusLabel(row.fromStatus)} → {statusLabel(row.toStatus)}
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
                <div className="receipt-preview-ask">
                  {csvItem ? (
                    <div className="flex flex-col gap-2 text-sm">
                      <p className="font-medium">{t("field.instance")}</p>
                      <p>
                        <InstanceAppLink inventoryItemId={csvItem.inventoryItemId}>
                          {csvItem.instanceNumber || "—"}
                        </InstanceAppLink>
                      </p>
                      <p>
                        {t("field.sku")}: {csvItem.productSku}
                      </p>
                      <p>
                        <NameWarehouseLink inventoryItemId={csvItem.inventoryItemId} sku={csvItem.productSku}>
                          {csvItem.productName}
                        </NameWarehouseLink>
                      </p>
                    </div>
                  ) : (
                    <p className="app-muted text-sm">{t("receipts.clickItem")}</p>
                  )}
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
      {docPreview && docHtml ? (
        <PaperPreview
          title={docPreview.label}
          html={docHtml}
          printLabel={t("docs.print")}
          onPrint={() =>
            void printHistoryDoc(docPreview, t, format).catch((err) => setError(errorMessage(err)))
          }
          onClose={() => setDocPreview(null)}
        />
      ) : null}
    </div>
  );
}

async function historyDocHtml(
  doc: {
    label: string;
    rows: StockMovementRow[];
    stocktake: StocktakeDetail | null;
    purchase: PurchaseDetail | null;
    sale: SaleDetail | null;
  },
  t: (key: import("../../i18n").MessageKey, vars?: Record<string, string | number>) => string,
  format: (grosze: number) => string,
): Promise<string> {
  if (doc.stocktake) {
    return stocktakeDocumentHtml(
      doc.stocktake,
      t,
      format,
      doc.rows[0]?.toLocationName ?? doc.rows[0]?.fromLocationName ?? "—",
    );
  }
  if (doc.purchase) {
    return receiptDocumentHtml({
      title: doc.label,
      date: formatDate(doc.purchase.purchase.purchaseDate),
      vendor: doc.purchase.purchase.vendor ?? "—",
      extra: format(doc.purchase.purchase.extraCostsGrosze),
      total: format(doc.purchase.purchase.itemsTotalGrosze + doc.purchase.purchase.extraCostsGrosze),
      skuLabel: t("field.sku"),
      itemLabel: t("field.instance"),
      nameLabel: t("field.name"),
      priceLabel: t("common.price"),
      meta: [
        doc.purchase.locationName ? `${t("field.warehouse")}: ${doc.purchase.locationName}` : "",
        `${t("field.delivery")}: ${format(doc.purchase.purchase.extraCostsGrosze)}`,
        doc.purchase.purchase.notes ? `${t("field.notes")}: ${doc.purchase.purchase.notes}` : "",
      ]
        .filter(Boolean)
        .join(" · "),
      lines: doc.purchase.items.map((item) => ({
        sku: item.productSku,
        instance: item.instanceNumber || "—",
        name: item.conditionLabel ? `${item.productName} · ${item.conditionLabel}` : item.productName,
        price: format(item.unitCostGrosze),
      })),
    });
  }
  if (doc.sale) {
    const seller = await getSellerProfile().catch(() => EMPTY_SELLER);
    const lines = doc.sale.lines?.length
      ? doc.sale.lines
      : [
          {
            inventoryItemId: doc.sale.sale.inventoryItemId,
            instanceNumber: doc.sale.sale.instanceNumber,
            productSku: doc.sale.sale.productSku,
            productName: doc.sale.sale.productName,
            salePriceGrosze: doc.sale.sale.salePriceGrosze,
          },
        ];
    return wzDocumentHtml({
      title: t("sales.issueDoc"),
      issueNumber: doc.sale.sale.issueNumber ?? doc.label,
      saleDate: formatDate(doc.sale.sale.saleDate),
      instanceNumber: doc.sale.sale.instanceNumber,
      productName: doc.sale.sale.productName,
      productSku: doc.sale.sale.productSku,
      salePrice: format(doc.sale.sale.salePriceGrosze),
      skuLabel: t("field.sku"),
      itemLabel: t("field.instance"),
      qtyLabel: t("field.qty"),
      priceLabel: t("common.price"),
      buyerLabel: t("sales.buyer"),
      customerName: [doc.sale.customer?.company, doc.sale.customer?.name ?? doc.sale.sale.customerName ?? "—"]
        .filter(Boolean)
        .join("\n"),
      phone: doc.sale.customer?.phone,
      email: doc.sale.customer?.email,
      address: formatPostalAddress(doc.sale.customer ?? {}),
      nip: doc.sale.customer?.nip,
      issuerLabel: t("sales.issuer"),
      sellerName: seller.name,
      sellerAddress: formatPostalAddress(seller) || seller.address,
      sellerNip: seller.nip,
      sellerPhone: seller.phone,
      sellerEmail: seller.email,
      platformLabel: t("field.channel"),
      platform: doc.sale.sale.channel,
      paymentLabel: t("field.payment"),
      payment: doc.sale.sale.paymentMethod,
      shippingLabel: t("field.shippingMethod"),
      shipping: doc.sale.sale.shippingMethod,
      lines: lines.map((line) => ({
        sku: line.productSku,
        instance: `${line.instanceNumber} — ${line.productName}`,
        price: format(line.salePriceGrosze),
      })),
      gifts: (doc.sale.gifts ?? []).map((gift) => ({
        sku: gift.productSku,
        instance: `${gift.instanceNumber} — ${gift.productName}`,
      })),
      giftLabel: format(0),
    });
  }
  const rows = doc.rows
    .map(
      (row) =>
        `<tr><td>${escapeHtml(row.instanceNumber || "—")}</td><td>${escapeHtml(row.productSku)}</td><td>${escapeHtml(row.productName)}</td><td>${escapeHtml(
          row.movementType === "LOCATION_CHANGE"
            ? `${row.fromLocationName ?? "—"} → ${row.toLocationName ?? "—"}`
            : `${row.fromStatus ?? "—"} → ${row.toStatus ?? "—"}`,
        )}</td></tr>`,
    )
    .join("");
  return htmlDocument(
    doc.label,
    `<h1>${escapeHtml(doc.label)}</h1>
    <table>
      <thead><tr><th>${escapeHtml(t("field.instance"))}</th><th>${escapeHtml(t("field.sku"))}</th><th>${escapeHtml(t("field.name"))}</th><th>${escapeHtml(t("field.status"))}</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`,
  );
}

async function printHistoryDoc(
  doc: {
    label: string;
    rows: StockMovementRow[];
    stocktake: StocktakeDetail | null;
    purchase: PurchaseDetail | null;
    sale: SaleDetail | null;
  },
  t: (key: import("../../i18n").MessageKey, vars?: Record<string, string | number>) => string,
  format: (grosze: number) => string,
): Promise<void> {
  if (doc.stocktake) {
    printStocktake(doc.stocktake, t, format, doc.rows[0]?.toLocationName ?? doc.rows[0]?.fromLocationName ?? "—");
    return;
  }
  if (doc.purchase) {
    printReceiptDocument({
      title: doc.label,
      date: formatDate(doc.purchase.purchase.purchaseDate),
      vendor: doc.purchase.purchase.vendor ?? "—",
      extra: format(doc.purchase.purchase.extraCostsGrosze),
      total: format(doc.purchase.purchase.itemsTotalGrosze + doc.purchase.purchase.extraCostsGrosze),
      skuLabel: t("field.sku"),
      itemLabel: t("field.instance"),
      nameLabel: t("field.name"),
      priceLabel: t("common.price"),
      meta: [
        doc.purchase.locationName ? `${t("field.warehouse")}: ${doc.purchase.locationName}` : "",
        `${t("field.delivery")}: ${format(doc.purchase.purchase.extraCostsGrosze)}`,
        doc.purchase.purchase.notes ? `${t("field.notes")}: ${doc.purchase.purchase.notes}` : "",
      ]
        .filter(Boolean)
        .join(" · "),
      lines: doc.purchase.items.map((item) => ({
        sku: item.productSku,
        instance: item.instanceNumber || "—",
        name: item.conditionLabel ? `${item.productName} · ${item.conditionLabel}` : item.productName,
        price: format(item.unitCostGrosze),
      })),
    });
    return;
  }
  if (doc.sale) {
    const seller = await getSellerProfile().catch(() => EMPTY_SELLER);
    const lines = doc.sale.lines?.length
      ? doc.sale.lines
      : [
          {
            inventoryItemId: doc.sale.sale.inventoryItemId,
            instanceNumber: doc.sale.sale.instanceNumber,
            productSku: doc.sale.sale.productSku,
            productName: doc.sale.sale.productName,
            salePriceGrosze: doc.sale.sale.salePriceGrosze,
          },
        ];
    printWarehouseIssue({
      title: t("sales.issueDoc"),
      issueNumber: doc.sale.sale.issueNumber ?? doc.label,
      saleDate: formatDate(doc.sale.sale.saleDate),
      instanceNumber: doc.sale.sale.instanceNumber,
      productName: doc.sale.sale.productName,
      productSku: doc.sale.sale.productSku,
      salePrice: format(doc.sale.sale.salePriceGrosze),
      skuLabel: t("field.sku"),
      itemLabel: t("field.instance"),
      qtyLabel: t("field.qty"),
      priceLabel: t("common.price"),
      buyerLabel: t("sales.buyer"),
      customerName: [doc.sale.customer?.company, doc.sale.customer?.name ?? doc.sale.sale.customerName ?? "—"]
        .filter(Boolean)
        .join("\n"),
      phone: doc.sale.customer?.phone,
      email: doc.sale.customer?.email,
      address: formatPostalAddress(doc.sale.customer ?? {}),
      nip: doc.sale.customer?.nip,
      issuerLabel: t("sales.issuer"),
      sellerName: seller.name,
      sellerAddress: formatPostalAddress(seller) || seller.address,
      sellerNip: seller.nip,
      sellerPhone: seller.phone,
      sellerEmail: seller.email,
      platformLabel: t("field.channel"),
      platform: doc.sale.sale.channel,
      paymentLabel: t("field.payment"),
      payment: doc.sale.sale.paymentMethod,
      shippingLabel: t("field.shippingMethod"),
      shipping: doc.sale.sale.shippingMethod,
      lines: lines.map((line) => ({
        sku: line.productSku,
        instance: `${line.instanceNumber} — ${line.productName}`,
        price: format(line.salePriceGrosze),
      })),
      gifts: (doc.sale.gifts ?? []).map((gift) => ({
        sku: gift.productSku,
        instance: `${gift.instanceNumber} — ${gift.productName}`,
      })),
      giftLabel: format(0),
    });
    return;
  }
  const rows = doc.rows
    .map(
      (row) =>
        `<tr><td>${escapeHtml(row.instanceNumber || "—")}</td><td>${escapeHtml(row.productSku)}</td><td>${escapeHtml(row.productName)}</td><td>${escapeHtml(
          row.movementType === "LOCATION_CHANGE"
            ? `${row.fromLocationName ?? "—"} → ${row.toLocationName ?? "—"}`
            : `${row.fromStatus ?? "—"} → ${row.toStatus ?? "—"}`,
        )}</td></tr>`,
    )
    .join("");
  printHtmlDocument(
    doc.label,
    `<h1>${escapeHtml(doc.label)}</h1>
    <table>
      <thead><tr><th>${escapeHtml(t("field.instance"))}</th><th>${escapeHtml(t("field.sku"))}</th><th>${escapeHtml(t("field.name"))}</th><th>${escapeHtml(t("field.status"))}</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`,
  );
}

function formatTimestamp(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(value);
  if (!match) return value;
  return `${match[3]}.${match[2]}.${match[1]} ${match[4]}:${match[5]}`;
}
