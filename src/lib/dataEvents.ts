import { useEffect } from "react";

export const DATA_CHANGED = "lego-warehouse-data-changed";

export function notifyDataChanged(): void {
  window.dispatchEvent(new Event(DATA_CHANGED));
}

export function useDataReload(load: () => void): void {
  useEffect(() => {
    let timer: number | undefined;
    const onChange = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => load(), 250);
    };
    window.addEventListener(DATA_CHANGED, onChange);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(DATA_CHANGED, onChange);
    };
  }, [load]);
}
