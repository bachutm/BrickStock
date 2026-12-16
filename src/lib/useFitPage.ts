import { useLayoutEffect, useRef, useState } from "react";

const HEAD_PX = 48;
const ROW_PX = 64;

export function useFitPage(extraBottom = 0, rowPx = ROW_PX) {
  const ref = useRef<HTMLDivElement>(null);
  const [pageSize, setPageSize] = useState(8);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;

    function measure() {
      const node = ref.current;
      if (!node) return;
      const height = node.clientHeight - extraBottom;
      if (height < 8) return;
      const table = node.querySelector("table");
      const head = table?.tHead?.offsetHeight || HEAD_PX;
      const row = table?.tBodies[0]?.rows[0];
      const rowH = row && row.offsetHeight >= 28 ? row.offsetHeight : rowPx;
      const next = Math.max(1, Math.floor((height - head - 6) / rowH));
      setPageSize((prev) => (prev === next ? prev : next));
    }

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const mo = new MutationObserver(measure);
    mo.observe(el, { childList: true, subtree: true });
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [extraBottom, rowPx]);

  return { ref, pageSize };
}

export function pageSlice<T>(
  items: T[],
  page: number,
  pageSize: number,
): { rows: T[]; page: number; pages: number } {
  const size = Math.max(1, pageSize);
  const pages = Math.max(1, Math.ceil(items.length / size));
  const safe = Math.min(Math.max(0, page), pages - 1);
  const start = safe * size;
  return { rows: items.slice(start, start + size), page: safe, pages };
}
