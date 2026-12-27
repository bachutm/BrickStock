import { useEffect, useState } from "react";
import { catalogSrc } from "../lib/catalogSrc";
import { readCatalogImage } from "../lib/inventoryApi";
import { THUMB_PLACEHOLDER } from "../lib/thumbPlaceholder";

type Props = {
  src?: string | null;
  sku?: string | null;
  alt?: string;
  onZoom?: (src: string) => void;
};

export function CatalogThumb({ src, sku, alt = "", onZoom }: Props) {
  const [current, setCurrent] = useState<string | null>(src ?? catalogSrc(sku) ?? THUMB_PLACEHOLDER);

  useEffect(() => {
    setCurrent(src ?? catalogSrc(sku) ?? THUMB_PLACEHOLDER);
  }, [src, sku]);

  async function fallback() {
    if (!sku) {
      setCurrent(THUMB_PLACEHOLDER);
      return;
    }
    try {
      const catalog = await readCatalogImage(sku);
      if (!catalog) {
        setCurrent(THUMB_PLACEHOLDER);
        return;
      }
      setCurrent(`data:${catalog.mimeType};base64,${catalog.dataBase64}`);
    } catch {
      setCurrent(THUMB_PLACEHOLDER);
    }
  }

  const shown = current ?? THUMB_PLACEHOLDER;
  const img = (
    <img
      src={shown}
      alt={alt}
      className="stock-thumb"
      onError={() => {
        if (shown.startsWith("data:")) {
          setCurrent(THUMB_PLACEHOLDER);
          return;
        }
        void fallback();
      }}
    />
  );
  if (!onZoom || shown === THUMB_PLACEHOLDER) return img;
  return (
    <button
      type="button"
      className="stock-thumb-btn"
      onClick={(event) => {
        event.stopPropagation();
        onZoom(shown);
      }}
    >
      {img}
    </button>
  );
}
