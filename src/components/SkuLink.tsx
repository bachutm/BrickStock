import { useEffect, useId, useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n";
import {
  loadSkuLinkTarget,
  openSkuInBrowser,
  SKU_LINK_OPEN_TARGETS,
  type SkuLinkTarget,
} from "../lib/skuLinks";

type Props = {
  sku: string;
  productType?: string;
  rebrickableSku?: string | null;
  className?: string;
  children?: ReactNode;
  title?: string;
};

function pickLabel(target: Exclude<SkuLinkTarget, "ask">, allLabel: string): string {
  switch (target) {
    case "rebrickable":
      return "Rebrickable";
    case "brickowl":
      return "BrickOwl";
    case "both":
      return "BrickLink + Rebrickable";
    case "all":
      return allLabel;
    default:
      return "BrickLink";
  }
}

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

  async function openTarget(target: Exclude<SkuLinkTarget, "ask">) {
    setAskOpen(false);
    await openSkuInBrowser(sku, productType, target, rebrickableSku);
  }

  function stopRow(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    event.nativeEvent.stopImmediatePropagation();
  }

  async function onClick(event: MouseEvent) {
    stopRow(event);
    const target = loadSkuLinkTarget();
    if (target === "ask") {
      setAskOpen(true);
      return;
    }
    await openSkuInBrowser(sku, productType, target, rebrickableSku);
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
        onClick={(e) => void onClick(e)}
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
              >
                <h3 id={titleId} className="confirm-title">
                  {t("sku.pickSite", { sku })}
                </h3>
                <div className="mt-4 flex flex-col gap-2">
                  {SKU_LINK_OPEN_TARGETS.map((target) => (
                    <button
                      key={target}
                      type="button"
                      className="app-btn app-btn-secondary"
                      onClick={() => void openTarget(target)}
                    >
                      {pickLabel(target, t("settings.skuOpensAll"))}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="app-btn app-btn-secondary"
                    onClick={() => setAskOpen(false)}
                  >
                    {t("common.cancel")}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
