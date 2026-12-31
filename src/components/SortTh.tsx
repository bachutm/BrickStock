import { useState } from "react";
import { InfoHover } from "./InfoHover";

export function SortTh({
  label,
  active,
  hint,
  info,
  onClick,
}: {
  label: string;
  active: boolean;
  hint: string;
  info?: string;
  onClick: () => void;
}) {
  return (
    <th>
      <span className="inline-flex items-center gap-1">
        <button
          type="button"
          className={`app-th-sort${active ? " is-active" : ""}`}
          title={hint}
          onClick={onClick}
        >
          {label}
        </button>
        {info ? <InfoHover text={info} /> : null}
      </span>
    </th>
  );
}

export function useClientSort<T>() {
  const [spec, setSpec] = useState<{ key: string; dir: number } | null>(null);
  function toggle(key: string) {
    setSpec((cur) => {
      if (cur?.key === key) return { key, dir: cur.dir * -1 };
      return { key, dir: 1 };
    });
  }
  function apply(
    rows: T[],
    pick: (row: T, key: string) => string | number | null | undefined,
  ): T[] {
    if (!spec) return rows;
    const dir = spec.dir;
    const key = spec.key;
    return [...rows].sort((a, b) => {
      const av = pick(a, key);
      const bv = pick(b, key);
      if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
      return String(av ?? "").localeCompare(String(bv ?? ""), "pl") * dir;
    });
  }
  return { spec, toggle, apply };
}
