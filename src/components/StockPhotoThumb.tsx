import { useCallback, useEffect, useState, type MouseEvent } from "react";
import {
  getInventoryPhoto,
  listInventoryPhotos,
  readCatalogImage,
} from "../lib/inventoryApi";
import { catalogSrc } from "../lib/catalogSrc";
import { fileSrc } from "../lib/fileSrc";
import { stockThumbSrc } from "../lib/stockThumb";
import { THUMB_PLACEHOLDER } from "../lib/thumbPlaceholder";

type Props = {
  inventoryItemId: number;
  productSku?: string;
  productImagePath?: string | null;
  photoCount: number;
  displayPhotoId?: number | null;
  onZoom?: (src: string) => void;
};

export function StockPhotoThumb({
  inventoryItemId,
  productSku,
  productImagePath,
  photoCount,
  displayPhotoId,
  onZoom,
}: Props) {
  const protocolSrc = catalogSrc(productSku) ?? fileSrc(productImagePath);
  const [skuSrc, setSkuSrc] = useState<string | null>(protocolSrc);
  const [userSrcs, setUserSrcs] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [chosenSrc, setChosenSrc] = useState<string | null>(null);
  const [catalogFailed, setCatalogFailed] = useState(false);

  useEffect(() => {
    setSkuSrc(catalogSrc(productSku) ?? fileSrc(productImagePath));
    setUserSrcs([]);
    setLoaded(false);
    setIndex(0);
    setChosenSrc(null);
    setCatalogFailed(false);
  }, [inventoryItemId, productImagePath, productSku, photoCount, displayPhotoId]);

  useEffect(() => {
    if (!displayPhotoId) {
      setChosenSrc(null);
      return;
    }
    let alive = true;
    void getInventoryPhoto(displayPhotoId)
      .then((row) => {
        if (!alive) return;
        setChosenSrc(`data:${row.mimeType};base64,${row.dataBase64}`);
      })
      .catch(() => {
        if (alive) setChosenSrc(null);
      });
    return () => {
      alive = false;
    };
  }, [displayPhotoId, inventoryItemId]);

  const loadCatalogFallback = useCallback(async (): Promise<string | null> => {
    if (!productSku) {
      const file = fileSrc(productImagePath);
      setSkuSrc(file);
      return file;
    }
    try {
      const catalog = await readCatalogImage(productSku);
      if (!catalog) {
        const file = fileSrc(productImagePath);
        setSkuSrc(file);
        return file;
      }
      const src = `data:${catalog.mimeType};base64,${catalog.dataBase64}`;
      setSkuSrc(src);
      return src;
    } catch {
      const file = fileSrc(productImagePath);
      setSkuSrc(file);
      return file;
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

  useEffect(() => {
    if (photoCount < 1 || loaded) return;
    void ensureUser();
  }, [photoCount, loaded, ensureUser]);

  async function onClick(event: MouseEvent) {
    event.stopPropagation();
    let catalog = skuSrc && skuSrc !== THUMB_PLACEHOLDER && !catalogFailed ? skuSrc : null;
    if (!catalog && productSku) {
      catalog = await loadCatalogFallback();
      if (catalog) setCatalogFailed(false);
    }
    let user = userSrcs;
    if (!loaded && photoCount > 0) {
      user = await ensureUser();
    }
    const slides: string[] = [];
    if (catalog) slides.push(catalog);
    slides.push(...user);
    if (slides.length === 0) return;
    const current =
      chosenSrc ?? slides[Math.min(index, slides.length - 1)] ?? slides[0]!;
    if (onZoom) {
      onZoom(current);
      if (slides.length > 1) {
        setChosenSrc(null);
        setIndex((prev) => (prev + 1) % slides.length);
      }
      return;
    }
    if (slides.length > 1) {
      setChosenSrc(null);
      setIndex((prev) => (prev + 1) % slides.length);
    }
  }

  const userSrc = userSrcs[Math.min(index, Math.max(userSrcs.length - 1, 0))] ?? null;
  const current = stockThumbSrc({
    chosenSrc,
    catalogSrc: skuSrc && skuSrc !== THUMB_PLACEHOLDER ? skuSrc : null,
    catalogFailed,
    userSrc,
    placeholder: THUMB_PLACEHOLDER,
  });

  return (
    <button type="button" className="stock-thumb-btn" onClick={(e) => void onClick(e)}>
      <img
        src={current}
        alt=""
        className="stock-thumb"
        onError={() => {
          if (chosenSrc && current === chosenSrc) {
            setChosenSrc(null);
            return;
          }
          if (userSrc && current === userSrc) {
            setUserSrcs((prev) => prev.filter((src) => src !== userSrc));
            return;
          }
          setCatalogFailed(true);
          if (skuSrc === THUMB_PLACEHOLDER || skuSrc?.startsWith("data:")) {
            setSkuSrc(null);
            return;
          }
          void loadCatalogFallback().then((src) => {
            if (!src) {
              setSkuSrc(null);
              setCatalogFailed(true);
            } else {
              setCatalogFailed(false);
            }
          });
        }}
      />
    </button>
  );
}
