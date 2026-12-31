import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n";
import { listInventory, readCatalogImage, type CatalogImage } from "../lib/inventoryApi";
import { itemDetailSlot } from "../lib/modalSlot";
import { statusLabelKey, type InventoryItem } from "../types/inventory";
import { ItemDetailModal } from "../features/stock/ItemDetailModal";

export function ProductWarehouseModal({
  sku,
  onClose,
}: {
  sku: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [rows, setRows] = useState<InventoryItem[]>([]);
  const [image, setImage] = useState<CatalogImage | null>(null);
  const [picked, setPicked] = useState<InventoryItem | null>(null);
  const closePicked = useRef(() => setPicked(null));
  closePicked.current = () => setPicked(null);

  useEffect(() => {
    return () => itemDetailSlot.release(closePicked.current);
  }, []);

  useEffect(() => {
    let alive = true;
    void Promise.all([listInventory({ query: sku.trim() }), readCatalogImage(sku.trim())]).then(
      async ([list, photo]) => {
        if (!alive) return;
        const match = list.find((row) => row.productSku.toLowerCase() === sku.trim().toLowerCase());
        const all = match ? await listInventory({ productId: match.productId }) : [];
        if (!alive) return;
        setRows(all);
        setImage(photo);
      },
    );
    return () => {
      alive = false;
    };
  }, [sku]);

  const first = rows[0];

  return createPortal(
    <>
      <div className="confirm-root" role="presentation">
        <button type="button" className="confirm-backdrop" aria-label={t("common.close")} onClick={onClose} />
        <div className="confirm-dialog receipt-preview" role="dialog" aria-modal="true">
          <div className="receipt-preview-product">
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-semibold tracking-tight">{sku}</h3>
              <button type="button" className="app-muted hover:underline" onClick={onClose}>
                {t("common.close")}
              </button>
            </div>
            {image ? (
              <img
                className="receipt-preview-photo"
                alt=""
                src={`data:${image.mimeType};base64,${image.dataBase64}`}
              />
            ) : (
              <div className="receipt-preview-photo" />
            )}
            <p className="text-lg font-semibold">{first?.productName ?? sku}</p>
            <p className="app-muted text-sm">
              {t("field.sku")}: {sku}
              {first?.productSeries ? ` · ${first.productSeries}` : ""}
            </p>
            <div className="app-table-wrap">
              <table className="app-table">
                <thead>
                  <tr>
                    <th>{t("field.instance")}</th>
                    <th>{t("field.warehouse")}</th>
                    <th>{t("field.status")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="app-muted">
                        {t("common.empty")}
                      </td>
                    </tr>
                  ) : (
                    rows.map((row) => (
                      <tr
                        key={row.id}
                        className="cursor-pointer hover:bg-[var(--surface-2)]"
                        onClick={() => {
                          itemDetailSlot.take(closePicked.current);
                          setPicked(row);
                        }}
                      >
                        <td>{row.instanceNumber || "—"}</td>
                        <td>{row.locationName ?? "—"}</td>
                        <td>{t(statusLabelKey(row.status))}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
          <div className="receipt-preview-ask">
            <p className="app-muted text-sm">{t("sku.instancesHint")}</p>
          </div>
        </div>
      </div>
      {picked ? (
        <ItemDetailModal
          item={picked}
          onClose={() => {
            itemDetailSlot.release(closePicked.current);
            setPicked(null);
          }}
        />
      ) : null}
    </>,
    document.body,
  );
}
