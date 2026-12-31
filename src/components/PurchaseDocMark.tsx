import { useI18n } from "../i18n";

export function PurchaseDocMark({ show }: { show: boolean }) {
  const { t } = useI18n();
  if (!show) return null;
  return (
    <span className="purchase-doc-mark" title={t("receipts.purchaseDocAttached")} aria-label={t("receipts.purchaseDocAttached")}>
      V
    </span>
  );
}
