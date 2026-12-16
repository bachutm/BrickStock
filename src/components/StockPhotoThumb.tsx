import { useCallback, useEffect, useState, type MouseEvent } from "react";
import {
  getInventoryPhoto,
  listInventoryPhotos,
} from "../lib/inventoryApi";
import { fileSrc } from "../lib/fileSrc";

type Props = {
  inventoryItemId: number;
  productImagePath?: string | null;
  photoCount: number;
};

export function StockPhotoThumb({
  inventoryItemId,
  productImagePath,
  photoCount,
}: Props) {
  const skuSrc = fileSrc(productImagePath);
  const [userSrcs, setUserSrcs] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setUserSrcs([]);
    setLoaded(false);
    setIndex(0);
  }, [inventoryItemId, productImagePath, photoCount]);

  const ensureUser = useCallback(async (): Promise<string[]> => {
    if (loaded || photoCount < 1 || busy) return userSrcs;
    setBusy(true);
    try {
      const metas = await listInventoryPhotos(inventoryItemId);
      const data = await Promise.all(metas.map((m) => getInventoryPhoto(m.id)));
      const next = data.map((row) => `data:${row.mimeType};base64,${row.dataBase64}`);
      setUserSrcs(next);
      setLoaded(true);
      return next;
    } catch {
      setLoaded(true);
      return userSrcs;
    } finally {
      setBusy(false);
    }
  }, [busy, inventoryItemId, loaded, photoCount, userSrcs]);

  async function onClick(event: MouseEvent) {
    event.stopPropagation();
    const had = (skuSrc ? 1 : 0) + userSrcs.length;
    let user = userSrcs;
    if (!loaded && photoCount > 0) {
      user = await ensureUser();
    }
    const count = (skuSrc ? 1 : 0) + user.length;
    if (count <= 1) {
      setIndex(0);
      return;
    }
    if (had === 0) {
      setIndex(0);
      return;
    }
    setIndex((prev) => (prev + 1) % count);
  }

  const slides: string[] = [];
  if (skuSrc) slides.push(skuSrc);
  slides.push(...userSrcs);
  const current = slides[Math.min(index, Math.max(slides.length - 1, 0))];

  if (!current) {
    return <span className="stock-thumb stock-thumb-empty" aria-hidden />;
  }

  const canCycle = (skuSrc ? 1 : 0) + Math.max(photoCount, userSrcs.length) > 1;

  if (!canCycle) {
    return <img src={current} alt="" className="stock-thumb" />;
  }

  return (
    <button type="button" className="stock-thumb-btn" onClick={(e) => void onClick(e)}>
      <img src={current} alt="" className="stock-thumb" />
    </button>
  );
}
