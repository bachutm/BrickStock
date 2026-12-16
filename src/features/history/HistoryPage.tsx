import { useCallback, useEffect, useState } from "react";
import { SortTh, useClientSort } from "../../components/SortTh";
import { createPortal } from "react-dom";
import { CatalogDbLinks } from "../../components/CatalogDbLinks";
import { useConfirm } from "../../components/ConfirmDialog";
import { PageBar } from "../../components/PageBar";
import { StatusOk } from "../../components/StatusOk";
import { useI18n } from "../../i18n";
import { useMoney } from "../../lib/CurrencyProvider";
import { errorMessage } from "../../lib/api";
import { useDataReload } from "../../lib/dataEvents";
import { listCsvImports, undoCsvImport } from "../../lib/importApi";
import {
  listPriceCorrections,
  type PriceChangeLine,
  type PriceCorrectionDoc,
} from "../../lib/settingsApi";
import { listStockMovements } from "../../lib/reportsApi";
import { pageSlice, useFitPage } from "../../lib/useFitPage";
import type { CsvImportSummary } from "../../types/import";
import { statusLabelKeyFromRaw } from "../../types/inventory";
import {
  isOrdinaryAdjustment,
  isPriceAdjustment,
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

  type LogLine =
    | { kind: "row"; at: string; row: StockMovementRow; mmSide?: "plus" | "minus" }
    | {
        kind: "csv";
        at: string;
        purchaseId: number;
        order: string;
        count: number;
        rows: StockMovementRow[];
      };

  const lines: LogLine[] = [
    ...plainRows.flatMap((row) =>
      row.movementType === "LOCATION_CHANGE"
        ? [
            { kind: "row" as const, at: row.createdAt, row, mmSide: "minus" as const },
            { kind: "row" as const, at: row.createdAt, row, mmSide: "plus" as const },
          ]
        : [{ kind: "row" as const, at: row.createdAt, row }],
    ),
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
    if (line.mmSide === "minus") return ["minus"];
    if (line.mmSide === "plus") return ["plus"];
    if (line.row.movementType === "PURCHASE") return ["pz"];
    if (line.row.movementType === "LOCATION_CHANGE") return ["plus", "minus"];
    if (line.row.movementType === "SALE") return ["sale"];
    if (isPriceAdjustment(line.row)) return ["price"];
    if (isOrdinaryAdjustment(line.row)) return ["adjust"];
    return ["other"];
  }

  const visible = docType ? lines.filter((line) => lineDocTypes(line).includes(docType)) : lines;
  const sortedLines = historySort
    .apply(
      visible.map((line) => ({
        at: line.at,
        label: line.kind === "csv" ? line.order : movementLabel(line.row, line.mmSide),
        instance: line.kind === "csv" ? String(line.count) : line.row.instanceNumber,
        status: line.kind === "row" ? (line.row.toStatus ?? line.row.fromStatus ?? "") : "csv",
        note: line.kind === "csv" ? line.order : (line.row.note ?? ""),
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
                <h3 className="confirm-title">
                  {priceDoc.docNumber.replace(/^KC\s+/i, `${t("move.priceAdjust")} `)}
                </h3>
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
                  <tr key={`${row.id}-${line.mmSide ?? "row"}`}>
                    <td className="px-3 py-2 whitespace-nowrap">{formatTimestamp(row.createdAt)}</td>
                    <td className="px-3 py-2">{movementLabel(row, line.mmSide)}</td>
                    <td className="px-3 py-2">
                      {row.instanceNumber} · {row.productName} ({row.productSku})
                    </td>
                    <td className="px-3 py-2">
                      {statusLabel(row.fromStatus)} → {statusLabel(row.toStatus)}
                    </td>
                    <td className="px-3 py-2">{row.note ?? "—"}</td>
                    <td className="px-3 py-2" />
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
                      <p className="text-lg font-semibold">{csvItem.productName}</p>
                      <p className="text-sm">
                        {csvItem.instanceNumber} · {csvItem.productSku}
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
                  <CatalogDbLinks sku={csvItem?.productSku ?? ""} />
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function formatTimestamp(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(value);
  if (!match) return value;
  return `${match[3]}.${match[2]}.${match[1]} ${match[4]}:${match[5]}`;
}
