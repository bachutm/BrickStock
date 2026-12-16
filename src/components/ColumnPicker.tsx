import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n, type MessageKey } from "../i18n";
import {
  STOCK_COLUMNS,
  reorderStockColumn,
  stockColumnsForPicker,
  stockColumnsFromPicker,
  type StockColumn,
  type StockColumnPrefs,
} from "../lib/stockColumns";

const LABEL_KEY: Record<StockColumn, MessageKey> = {
  number: "field.instance",
  sku: "field.sku",
  name: "field.name",
  series: "field.series",
  type: "field.type",
  condition: "field.condition",
  warehouse: "field.warehouse",
  status: "field.status",
  purchase: "field.purchase",
  valuation: "field.valuation",
  photos: "field.photos",
};

type Props = {
  value: StockColumnPrefs;
  onChange: (next: StockColumnPrefs) => void;
};

export function ColumnPicker({ value, onChange }: Props) {
  const { t } = useI18n();
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [dragId, setDragId] = useState<StockColumn | null>(null);
  const [overId, setOverId] = useState<StockColumn | null>(null);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const visible = STOCK_COLUMNS.filter((id) => value.visible[id]).length;
  const picker = stockColumnsForPicker(value.order);

  function dropOn(target: StockColumn) {
    if (!dragId || dragId === target) {
      setDragId(null);
      setOverId(null);
      return;
    }
    onChange({
      ...value,
      order: stockColumnsFromPicker(reorderStockColumn(picker, dragId, target)),
    });
    setDragId(null);
    setOverId(null);
  }

  return (
    <>
      <button
        type="button"
        className={`filter-pill${open ? " is-open" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {t("stock.columns")}
        <span className="filter-badge">{visible}</span>
      </button>
      {open
        ? createPortal(
            <div className="filter-sheet-root" role="presentation">
              <button
                type="button"
                className="filter-sheet-backdrop"
                aria-label={t("common.close")}
                onClick={() => setOpen(false)}
              />
              <div className="filter-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
                <div className="filter-sheet-handle" aria-hidden />
                <div className="filter-sheet-header">
                  <h3 id={titleId} className="filter-sheet-title">
                    {t("stock.columns")}
                  </h3>
                  <button type="button" className="filter-link" onClick={() => setOpen(false)}>
                    {t("common.close")}
                  </button>
                </div>
                <p className="app-muted px-1 pb-2 text-xs">{t("stock.columnHint")}</p>
                <div className="filter-sheet-body">
                  {picker.map((id) => (
                    <div
                      key={id}
                      className={`column-picker-row${dragId === id ? " is-dragging" : ""}${
                        overId === id ? " is-over" : ""
                      }`}
                      draggable
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData("text/plain", id);
                        setDragId(id);
                      }}
                      onDragOver={(event) => {
                        event.preventDefault();
                        event.dataTransfer.dropEffect = "move";
                        setOverId(id);
                      }}
                      onDragEnd={() => {
                        setDragId(null);
                        setOverId(null);
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        dropOn(id);
                      }}
                    >
                      <span className="column-picker-handle" aria-hidden>
                        ⋮⋮
                      </span>
                      <label className="flex flex-1 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={value.visible[id]}
                          disabled={value.visible[id] && visible <= 1}
                          onChange={(e) =>
                            onChange({
                              ...value,
                              visible: { ...value.visible, [id]: e.target.checked },
                            })
                          }
                        />
                        {t(LABEL_KEY[id])}
                      </label>
                    </div>
                  ))}
                </div>
              </div>
            </div>,
            document.getElementById("root") ?? document.body,
          )
        : null}
    </>
  );
}
