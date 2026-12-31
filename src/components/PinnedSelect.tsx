import { useEffect, useRef, useState } from "react";
import { FilterDrop } from "./FilterDrop";

export type PinnedOption = {
  value: string;
  label: string;
};

export function PinnedSelect({
  label,
  value,
  options,
  onChange,
  name = "filter-pinned",
}: {
  label: string;
  value: string;
  options: PinnedOption[];
  onChange: (value: string) => void;
  name?: string;
}) {
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.value === value)?.label ?? label;

  useEffect(() => {
    function onPointer(event: MouseEvent) {
      const details = detailsRef.current;
      if (!details?.open) return;
      if (event.target instanceof Node && details.contains(event.target)) return;
      if (event.target instanceof Element && event.target.closest("[data-filter-drop]")) return;
      details.open = false;
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && detailsRef.current) detailsRef.current.open = false;
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <div className="filter-pinned">
      <span className="filter-pinned-label">{label}</span>
      <details
        ref={detailsRef}
        name={name}
        onToggle={(event) => setOpen(event.currentTarget.open)}
      >
        <summary className="filter-pinned-select cursor-pointer list-none">{selected}</summary>
        <FilterDrop open={open} anchorRef={detailsRef} role="listbox" label={label}>
          {options.map((option) => (
            <button
              key={`${option.value}-${option.label}`}
              type="button"
              className={`filter-option${option.value === value ? " is-selected" : ""}`}
              onClick={() => {
                onChange(option.value);
                if (detailsRef.current) detailsRef.current.open = false;
              }}
            >
              {option.label}
            </button>
          ))}
        </FilterDrop>
      </details>
    </div>
  );
}
