import { useI18n } from "../i18n";
import { openSkuInBrowser, type SkuLinkTarget } from "../lib/skuLinks";

const DBS: Array<{ id: Exclude<SkuLinkTarget, "ask" | "both" | "all">; label: string }> = [
  { id: "bricklink", label: "BrickLink" },
  { id: "brickowl", label: "BrickOwl" },
  { id: "rebrickable", label: "Rebrickable" },
];

export function CatalogDbLinks({
  sku,
  productType = "SET",
  rebrickableSku,
}: {
  sku: string;
  productType?: string;
  rebrickableSku?: string | null;
}) {
  const { t } = useI18n();
  if (!sku.trim()) {
    return <p className="app-muted text-sm">{t("receipts.clickItem")}</p>;
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="font-medium">{t("receipts.openDbs")}</p>
      <p className="app-muted text-sm">{t("receipts.checkCatalogHint")}</p>
      {DBS.map((db) => (
        <button
          key={db.id}
          type="button"
          className="app-btn app-btn-secondary"
          onClick={() => void openSkuInBrowser(sku, productType, db.id, rebrickableSku)}
        >
          {db.label}
        </button>
      ))}
    </div>
  );
}
