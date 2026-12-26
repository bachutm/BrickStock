import { useEffect, useId, useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n";
import { openSkuInBrowser } from "../lib/skuLinks";
import { ProductWarehouseModal } from "./ProductWarehouseModal";

type Props = {
  sku: string;
  productType?: string;
  rebrickableSku?: string | null;
  className?: string;
  children?: ReactNode;
  title?: string;
};

const SITES = [
  ["bricklink", "BrickLink"],
  ["rebrickable", "Rebrickable"],
  ["brickowl", "BrickOwl"],
] as const;

export function SkuLink({
  sku,
  productType = "SET",
  rebrickableSku,
  className,
  children,
  title,
}: Props) {
  const { t } = useI18n();
  const titleId = useId();
  const [askOpen, setAskOpen] = useState(false);
  const [warehouseOpen, setWarehouseOpen] = useState(false);

  function showInWarehouse() {
    setAskOpen(false);
    setWarehouseOpen(true);
  }

  function stopRow(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    event.nativeEvent.stopImmediatePropagation();
  }

  function onClick(event: MouseEvent) {
    stopRow(event);
    setAskOpen(true);
  }

  useEffect(() => {
    if (!askOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setAskOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [askOpen]);

  return (
    <>
      <button
        type="button"
        className={className ?? "sku-link"}
        onClick={onClick}
        onMouseDown={stopRow}
        onPointerDown={stopRow}
        title={title ?? t("sku.openInBrowser", { sku })}
      >
        {children ?? sku}
      </button>
      {askOpen
        ? createPortal(
            <div className="confirm-root" role="presentation">
              <button
                type="button"
                className="confirm-backdrop"
                aria-label={t("common.cancel")}
                onClick={() => setAskOpen(false)}
              />
              <div
                className="confirm-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                style={{ width: "min(28rem, 100%)" }}
              >
                <h3 id={titleId} className="confirm-title">
                  {t("sku.pickSite", { sku })}
                </h3>
                <div className="mt-4 grid grid-cols-3 gap-2">
                  {SITES.map(([target, label]) => (
                    <button
                      key={target}
                      type="button"
                      className="app-btn app-btn-secondary"
                      onClick={() => {
                        setAskOpen(false);
                        void openSkuInBrowser(sku, productType, target, rebrickableSku);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="app-btn app-btn-secondary mt-3 w-full"
                  onClick={showInWarehouse}
                >
                  {t("sku.showInWarehouse")}
                </button>
                <button
                  type="button"
                  className="app-btn app-btn-secondary mt-3 w-full"
                  onClick={() => setAskOpen(false)}
                >
                  {t("common.cancel")}
                </button>
              </div>
            </div>,
            document.body,
          )
        : null}
      {warehouseOpen ? <ProductWarehouseModal sku={sku} onClose={() => setWarehouseOpen(false)} /> : null}
    </>
  );
}
