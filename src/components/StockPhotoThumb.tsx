import { useCallback, useEffect, useState, type MouseEvent } from "react";
import {
  getInventoryPhoto,
  listInventoryPhotos,
  readCatalogImage,
} from "../lib/inventoryApi";
import { catalogSrc } from "../lib/catalogSrc";
import { fileSrc } from "../lib/fileSrc";

type Props = {
  inventoryItemId: number;
  productSku?: string;
  productImagePath?: string | null;
  photoCount: number;
  onZoom?: (src: string) => void;
};

export function StockPhotoThumb({
  inventoryItemId,
  productSku,
  productImagePath,
  photoCount,
  onZoom,
}: Props) {
  const protocolSrc = catalogSrc(productSku) ?? fileSrc(productImagePath);
  const [skuSrc, setSkuSrc] = useState<string | null>(protocolSrc);
  const [userSrcs, setUserSrcs] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSkuSrc(catalogSrc(productSku) ?? fileSrc(productImagePath));
    setUserSrcs([]);
    setLoaded(false);
    setIndex(0);
  }, [inventoryItemId, productImagePath, productSku, photoCount]);

  const loadCatalogFallback = useCallback(async (): Promise<string | null> => {
    if (!productSku) return fileSrc(productImagePath);
    try {
      const catalog = await readCatalogImage(productSku);
      if (!catalog) return fileSrc(productImagePath);
      const src = `data:${catalog.mimeType};base64,${catalog.dataBase64}`;
      setSkuSrc(src);
      return src;
    } catch {
      return fileSrc(productImagePath);
    }
  }, [productImagePath, productSku]);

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
    let catalog = skuSrc;
    if (!catalog && productSku) {
      catalog = await loadCatalogFallback();
    }
    let user = userSrcs;
    if (!loaded && photoCount > 0) {
      user = await ensureUser();
    }
    const slides: string[] = [];
    if (catalog) slides.push(catalog);
    slides.push(...user);
    if (slides.length === 0) return;
    const current = slides[Math.min(index, slides.length - 1)] ?? slides[0]!;
    if (onZoom) {
      onZoom(current);
      if (slides.length > 1) {
        setIndex((prev) => (prev + 1) % slides.length);
      }
      return;
    }
    if (slides.length > 1) {
      setIndex((prev) => (prev + 1) % slides.length);
    }
  }

  const slides: string[] = [];
  if (skuSrc) slides.push(skuSrc);
  slides.push(...userSrcs);
  const current = slides[Math.min(index, Math.max(slides.length - 1, 0))];

  if (!current) {
    if (!productImagePath && !productSku && photoCount < 1) {
      return <span className="stock-thumb stock-thumb-empty" aria-hidden />;
    }
    return (
      <button type="button" className="stock-thumb-btn" onClick={(e) => void onClick(e)}>
        <span className="stock-thumb stock-thumb-empty" aria-hidden />
      </button>
    );
  }

  return (
    <button type="button" className="stock-thumb-btn" onClick={(e) => void onClick(e)}>
      <img
        src={current}
        alt=""
        className="stock-thumb"
        onError={() => {
          if (skuSrc?.startsWith("data:")) return;
          void loadCatalogFallback();
        }}
      />
    </button>
  );
}
