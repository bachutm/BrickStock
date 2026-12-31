import { useEffect, useState } from "react";
import {
  closeWarehousePreview,
  subscribeWarehousePreview,
  warehousePreviewSku,
} from "../lib/warehousePreview";
import { ProductWarehouseModal } from "./ProductWarehouseModal";

export function WarehousePreviewHost() {
  const [sku, setSku] = useState<string | null>(warehousePreviewSku);

  useEffect(() => subscribeWarehousePreview(() => setSku(warehousePreviewSku())), []);

  if (!sku) return null;
  return <ProductWarehouseModal key={sku} sku={sku} onClose={closeWarehousePreview} />;
}
