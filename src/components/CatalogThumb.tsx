import { useEffect, useState } from "react";
import { catalogSrc } from "../lib/catalogSrc";
import { readCatalogImage } from "../lib/inventoryApi";

type Props = {
  src?: string | null;
  sku?: string | null;
  alt?: string;
  onZoom?: (src: string) => void;
};

export function CatalogThumb({ src, sku, alt = "", onZoom }: Props) {
  const [current, setCurrent] = useState<string | null>(src ?? catalogSrc(sku));

  useEffect(() => {
    setCurrent(src ?? catalogSrc(sku));
  }, [src, sku]);

  async function fallback() {
    if (!sku) {
      setCurrent(null);
      return;
    }
    try {
      const catalog = await readCatalogImage(sku);
      if (!catalog) {
        setCurrent(null);
        return;
      }
      setCurrent(`data:${catalog.mimeType};base64,${catalog.dataBase64}`);
    } catch {
      setCurrent(null);
    }
  }

  if (!current) {
    return <span className="stock-thumb stock-thumb-empty" aria-hidden />;
  }
  const img = (
    <img
      src={current}
      alt={alt}
      className="stock-thumb"
      onError={() => {
        if (current.startsWith("data:")) {
          setCurrent(null);
          return;
        }
        void fallback();
      }}
    />
  );
  if (!onZoom) return img;
  return (
    <button
      type="button"
      className="stock-thumb-btn"
      onClick={(event) => {
        event.stopPropagation();
        onZoom(current);
      }}
    >
      {img}
    </button>
  );
}
