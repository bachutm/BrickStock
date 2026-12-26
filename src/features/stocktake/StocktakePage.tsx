import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { SortTh, useClientSort } from "../../components/SortTh";
import { SkuLink } from "../../components/SkuLink";
import { InstanceAppLink } from "../../components/InstanceAppLink";
import { NameWarehouseLink } from "../../components/NameWarehouseLink";
import { printStocktake, stocktakeDocumentHtml } from "./printStocktake";
import { PaperPreview } from "../../components/PaperPreview";
import { useConfirm } from "../../components/ConfirmDialog";
import { StatusOk } from "../../components/StatusOk";
import { useI18n } from "../../i18n";
import { errorMessage } from "../../lib/api";
import { useDataReload } from "../../lib/dataEvents";
import { useMoney } from "../../lib/CurrencyProvider";
import { locationLabel } from "../../lib/locationLabel";
import { listLocations } from "../../lib/locationsApi";
import {
  approveStocktake,
  cancelStocktake,
  createStocktake,
  getStocktake,
  listStocktakes,
  markStocktakeLine,
  setStocktakeCounts,
  undoStocktake,
  type StocktakeCount,
  type StocktakeDetail,
  type StocktakeLine,
  type StocktakeSummary,
} from "../../lib/stocktakeApi";
import type { Location } from "../../types/location";

type Step = "count" | "preview";

export function StocktakePage() {
  const { t } = useI18n();
  const { format } = useMoney();
  const { confirm, dialog } = useConfirm();
  const [rows, setRows] = useState<StocktakeSummary[]>([]);
  const [detail, setDetail] = useState<StocktakeDetail | null>(null);
  const [locations, setLocations] = useState<Location[]>([]);
  const [locationId, setLocationId] = useState("");
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [surplusDrafts, setSurplusDrafts] = useState<Record<number, string>>({});
  const [step, setStep] = useState<Step>("count");
  const [paperOpen, setPaperOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const countSort = useClientSort<StocktakeCount>();
  const previewSort = useClientSort<StocktakeCount>();

  const load = useCallback(async () => {
    try {
      const [sessions, locationRows] = await Promise.all([listStocktakes(), listLocations()]);
      setRows(sessions);
      setLocations(locationRows);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useDataReload(load);

  const counts = detail?.counts ?? [];
  const lines = detail?.lines ?? [];
  const instanceLines = (sku: string) =>
    lines.filter((line) => line.productSku === sku && line.foundState !== "surplus" && line.instanceNumber);
  const sortedCounts = useMemo(
    () =>
      countSort.apply(counts, (row, key) => {
        if (key === "sku") return row.sku;
        if (key === "name") return row.name;
        if (key === "expected") return row.expectedQty;
        if (key === "expectedValue") return row.expectedValueGrosze;
        return Number(drafts[row.productId] || 0);
      }),
    [countSort, counts, drafts],
  );
  const sortedPreview = useMemo(
    () =>
      previewSort.apply(counts, (row, key) => {
        const counted = row.countedQty ?? 0;
        if (key === "sku") return row.sku;
        if (key === "name") return row.name;
        if (key === "expected") return row.expectedQty;
        if (key === "counted") return counted;
        if (key === "expectedValue") return row.expectedValueGrosze;
        if (key === "countedValue") return row.countedValueGrosze ?? 0;
        if (key === "diffValue") return (row.countedValueGrosze ?? 0) - row.expectedValueGrosze;
        return counted - row.expectedQty;
      }),
    [counts, previewSort],
  );

  function openDetail(next: StocktakeDetail) {
    setDetail(next);
    const nextDrafts: Record<number, string> = {};
    for (const row of next.counts) {
      nextDrafts[row.productId] = row.countedQty == null ? "" : String(row.countedQty);
    }
    setDrafts(nextDrafts);
    const nextSurplus: Record<number, string> = {};
    for (const row of next.counts) {
      const found = next.lines.filter(
        (line) => line.productSku === row.sku && line.foundState === "found",
      ).length;
      const counted = row.countedQty ?? found;
      nextSurplus[row.productId] = String(Math.max(0, counted - found));
    }
    setSurplusDrafts(nextSurplus);
    setStep(next.summary.status === "open" ? "count" : "preview");
  }

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    if (!locationId) {
      setError(t("stocktake.needWarehouse"));
      return;
    }
    try {
      const created = await createStocktake({ locationId: Number(locationId) });
      openDetail(created);
      await load();
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  function parsedCounts(source: StocktakeLine[]): Array<{ productId: number; countedQty: number }> | null {
    const next: Array<{ productId: number; countedQty: number }> = [];
    for (const row of counts) {
      const surplusRaw = (surplusDrafts[row.productId] ?? "0").trim();
      if (!/^\d+$/.test(surplusRaw)) return null;
      const found = source.filter(
        (line) => line.productSku === row.sku && line.foundState === "found",
      ).length;
      next.push({ productId: row.productId, countedQty: found + Number(surplusRaw) });
    }
    return next;
  }

  async function onSaveCount() {
    if (!detail) return;
    const parsed = parsedCounts(detail.lines);
    if (!parsed) {
      setError(t("stocktake.needCounts"));
      return;
    }
    try {
      const saved = await setStocktakeCounts(detail.summary.id, parsed);
      openDetail(saved);
      setMessage(t("msg.draftSaved"));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function onPreview() {
    if (!detail) return;
    try {
      let current = detail;
      for (const line of current.lines) {
        if (line.foundState === "unchecked" && line.instanceNumber) {
          current = await markStocktakeLine(current.summary.id, line.instanceNumber, "missing");
        }
      }
      const parsed = parsedCounts(current.lines);
      if (!parsed) {
        setError(t("stocktake.needCounts"));
        return;
      }
      const saved = await setStocktakeCounts(current.summary.id, parsed);
      openDetail(saved);
      setStep("preview");
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function toggleInstance(line: StocktakeLine) {
    if (!detail || !line.instanceNumber || detail.summary.status !== "open") return;
    const nextState = line.foundState === "found" ? "missing" : "found";
    try {
      const saved = await markStocktakeLine(detail.summary.id, line.instanceNumber, nextState);
      setDetail(saved);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function onApprove() {
    if (!detail) return;
    const ok = await confirm({
      title: t("stocktake.approve"),
      message: t("stocktake.approveMsg"),
      confirmLabel: t("stocktake.approve"),
    });
    if (!ok) return;
    try {
      const approved = await approveStocktake(detail.summary.id);
      openDetail(approved);
      setMessage(
        t("stocktake.approvedDoc", { doc: approved.summary.docNumber ?? approved.summary.name }),
      );
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const warehouseName = (id: number | null) => {
    const location = locations.find((row) => row.id === id);
    return location ? locationLabel(location) : "—";
  };

  const statusLabel = (status: string) => {
    if (status === "open") return t("stocktake.statusOpen");
    if (status === "approved") return t("stocktake.statusApproved");
    return status;
  };

  return (
    <div className="flex flex-col gap-4">
      {dialog}
      {error ? <p className="app-error">{error}</p> : null}
      <StatusOk text={message} onClose={() => setMessage(null)} />
      <form className="app-card flex w-fit max-w-full flex-wrap items-end gap-3 p-4" onSubmit={(event) => void onCreate(event)}>
        <label className="flex w-64 flex-col gap-1 text-sm">
          <span className="app-muted">{t("field.warehouse")}</span>
          <select
            className="app-input"
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            required
          >
            <option value="">{t("stocktake.pickWarehouse")}</option>
            {locations.map((location) => (
              <option key={location.id} value={location.id}>
                {locationLabel(location)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="app-btn app-btn-primary">
          {t("stocktake.start")}
        </button>
      </form>

      <div className="app-table-wrap">
        <table className="app-table">
          <thead>
            <tr>
              <th>{t("stocktake.doc")}</th>
              <th>{t("field.warehouse")}</th>
              <th>{t("field.status")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={3} className="app-muted">
                  {t("stocktake.empty")}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <button
                      type="button"
                      className="text-[var(--accent)] hover:underline"
                      onClick={() =>
                        void getStocktake(row.id)
                          .then(openDetail)
                          .catch((err) => setError(errorMessage(err)))
                      }
                    >
                      {row.docNumber ?? row.name}
                    </button>
                  </td>
                  <td>{warehouseName(row.locationId)}</td>
                  <td>{statusLabel(row.status)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {detail ? (
        <div className="app-card flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-medium">{detail.summary.docNumber ?? detail.summary.name}</h3>
            <span className="app-muted text-sm">{warehouseName(detail.summary.locationId)}</span>
            {detail.summary.status === "open" ? (
              <button
                type="button"
                className="app-btn app-btn-secondary ml-auto"
                onClick={() =>
                  void cancelStocktake(detail.summary.id)
                    .then(() => {
                      setPaperOpen(false);
                      setDetail(null);
                      return load();
                    })
                    .catch((err) => setError(errorMessage(err)))
                }
              >
                {t("common.cancel")}
              </button>
            ) : null}
            {detail.summary.status === "open" && step === "count" ? (
              <>
                <button type="button" className="app-btn app-btn-secondary" onClick={() => void onSaveCount()}>
                  {t("common.save")}
                </button>
                <button type="button" className="app-btn app-btn-primary" onClick={() => void onPreview()}>
                  {t("stocktake.preview")}
                </button>
              </>
            ) : null}
            {detail.summary.status === "open" && step === "preview" ? (
              <>
                <button type="button" className="app-btn app-btn-secondary" onClick={() => setStep("count")}>
                  {t("stocktake.correct")}
                </button>
                <button type="button" className="app-btn app-btn-primary" onClick={() => void onApprove()}>
                  {t("stocktake.approve")}
                </button>
              </>
            ) : null}
            {detail.summary.status !== "open" || step === "preview" ? (
              <>
                <button
                  type="button"
                  className="app-btn app-btn-secondary"
                  onClick={() => setPaperOpen(true)}
                >
                  {t("docs.preview")}
                </button>
                <button
                  type="button"
                  className="app-btn app-btn-secondary"
                  onClick={() => printStocktake(detail, t, format, warehouseName(detail.summary.locationId))}
                >
                  {t("docs.print")}
                </button>
              </>
            ) : null}
            <button
              type="button"
              className="app-btn app-btn-secondary"
              onClick={() => {
                setPaperOpen(false);
                setDetail(null);
              }}
            >
              {t("common.close")}
            </button>
            {detail.summary.status === "approved" ? (
              <button
                type="button"
                className="app-btn app-btn-secondary"
                onClick={() =>
                  void undoStocktake(detail.summary.id)
                    .then((next) => {
                      openDetail(next);
                      return load();
                    })
                    .catch((err) => setError(errorMessage(err)))
                }
              >
                {t("stocktake.undo")}
              </button>
            ) : null}
          </div>

          {detail.summary.status === "open" && step === "count" ? (
            <div className="app-table-wrap">
              <table className="app-table">
                <thead>
                  <tr>
                    {(
                      [
                        ["sku", t("field.sku")],
                        ["name", t("field.name")],
                        ["expected", t("stocktake.expected")],
                        ["expectedValue", t("stocktake.expectedValue")],
                        ["counted", t("stocktake.instances")],
                        ["surplus", t("stocktake.surplusQty")],
                      ] as const
                    ).map(([key, label]) => (
                      <SortTh
                        key={key}
                        label={label}
                        hint={t("field.sortHint")}
                        active={countSort.spec?.key === key}
                        onClick={() => countSort.toggle(key)}
                      />
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sortedCounts.map((row) => (
                    <tr key={row.productId}>
                      <td>
                        <SkuLink sku={row.sku} />
                      </td>
                      <td>
                        <NameWarehouseLink sku={row.sku}>{row.name}</NameWarehouseLink>
                      </td>
                      <td>{row.expectedQty}</td>
                      <td>{format(row.expectedValueGrosze)}</td>
                      <td>
                        <div className="flex flex-col gap-1">
                          {instanceLines(row.sku).map((line) => (
                            <label key={line.id} className="flex items-center gap-2 text-sm">
                              <input
                                type="checkbox"
                                checked={line.foundState === "found"}
                                onChange={() => void toggleInstance(line)}
                              />
                              <InstanceAppLink inventoryItemId={line.inventoryItemId}>
                                {line.instanceNumber}
                              </InstanceAppLink>
                            </label>
                          ))}
                        </div>
                      </td>
                      <td>
                        <input
                          className="app-input"
                          inputMode="numeric"
                          aria-label={`${t("stocktake.surplusQty")} ${row.sku}`}
                          value={surplusDrafts[row.productId] ?? "0"}
                          onChange={(e) =>
                            setSurplusDrafts((cur) => ({ ...cur, [row.productId]: e.target.value }))
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="app-table-wrap">
              <table className="app-table">
                <thead>
                  <tr>
                    {(
                      [
                        ["sku", t("field.sku")],
                        ["name", t("field.name")],
                        ["expected", t("stocktake.expected")],
                        ["instances", t("stocktake.instances")],
                        ["counted", t("stocktake.counted")],
                        ["diff", t("stocktake.diff")],
                        ["expectedValue", t("stocktake.expectedValue")],
                        ["countedValue", t("stocktake.countedValue")],
                        ["diffValue", t("stocktake.diffValue")],
                      ] as const
                    ).map(([key, label]) => (
                      <SortTh
                        key={key}
                        label={label}
                        hint={t("field.sortHint")}
                        active={previewSort.spec?.key === key}
                        onClick={() => previewSort.toggle(key)}
                      />
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sortedPreview.map((row) => {
                    const counted = row.countedQty ?? 0;
                    return (
                      <tr key={row.productId}>
                        <td>
                          <SkuLink sku={row.sku} />
                        </td>
                        <td>
                          <NameWarehouseLink sku={row.sku}>{row.name}</NameWarehouseLink>
                        </td>
                        <td>{row.expectedQty}</td>
                        <td>
                          <div className="flex flex-col gap-0.5 text-sm">
                            {instanceLines(row.sku).map((line) => (
                              <span key={line.id}>
                                <InstanceAppLink inventoryItemId={line.inventoryItemId}>
                                  {line.instanceNumber}
                                </InstanceAppLink>
                                {" · "}
                                {line.foundState === "found"
                                  ? t("stocktake.found")
                                  : t("stocktake.missing")}
                              </span>
                            ))}
                            {lines
                              .filter((line) => line.foundState === "surplus" && (line.productSku === row.sku || line.surplusSku === row.sku))
                              .map((line) => (
                                <span key={line.id}>
                                  {line.instanceNumber ? (
                                    <InstanceAppLink inventoryItemId={line.inventoryItemId}>
                                      {line.instanceNumber}
                                    </InstanceAppLink>
                                  ) : (
                                    t("stocktake.newInstances")
                                  )}
                                  {" · "}
                                  {t("stocktake.surplus")}
                                </span>
                              ))}
                            {detail.summary.status === "open" &&
                            counted > instanceLines(row.sku).filter((line) => line.foundState === "found").length ? (
                              <span className="app-muted">{t("stocktake.newInstances")}</span>
                            ) : null}
                          </div>
                        </td>
                        <td>{counted}</td>
                        <td>{counted - row.expectedQty}</td>
                        <td>{format(row.expectedValueGrosze)}</td>
                        <td>{format(row.countedValueGrosze ?? 0)}</td>
                        <td>{format((row.countedValueGrosze ?? 0) - row.expectedValueGrosze)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {detail.summary.status !== "open" || step === "preview" ? (
            <p className="text-sm">
              {t("stocktake.expectedValue")}: {format(counts.reduce((sum, row) => sum + row.expectedValueGrosze, 0))}
              {" · "}
              {t("stocktake.countedValue")}: {format(counts.reduce((sum, row) => sum + (row.countedValueGrosze ?? 0), 0))}
              {" · "}
              {t("stocktake.diffValue")}: {format(counts.reduce((sum, row) => sum + ((row.countedValueGrosze ?? 0) - row.expectedValueGrosze), 0))}
              {" · "}
              {t("stocktake.missingZero")}
            </p>
          ) : null}
        </div>
      ) : null}
      {detail && paperOpen ? (
        <PaperPreview
          title={detail.summary.docNumber ?? detail.summary.name}
          html={stocktakeDocumentHtml(detail, t, format, warehouseName(detail.summary.locationId))}
          printLabel={t("docs.print")}
          onPrint={() => printStocktake(detail, t, format, warehouseName(detail.summary.locationId))}
          onClose={() => setPaperOpen(false)}
        />
      ) : null}
    </div>
  );
}
