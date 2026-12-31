import { Fragment, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n";
import { FilterDrop } from "./FilterDrop";
import { PinnedSelect } from "./PinnedSelect";

export type FilterOption = {
  value: string;
  label: string;
};

export type FilterSection = {
  id: string;
  label: string;
  value: string;
  options: FilterOption[];
  onChange: (value: string) => void;
  pinned?: boolean;
};

type Props = {
  query: string;
  onQueryChange: (value: string) => void;
  searchPlaceholder?: string;
  filters: FilterSection[];
  leading?: ReactNode;
  pinnedAfter?: { id: string; node: ReactNode };
  menu?: "sheet" | "dropdown";
};

type OpenPanel = "filters" | "sort" | null;

export function FilterToolbar({
  query,
  onQueryChange,
  searchPlaceholder,
  filters,
  leading,
  pinnedAfter,
  menu = "dropdown",
}: Props) {
  const { t } = useI18n();
  const resolvedPlaceholder = searchPlaceholder ?? t("filter.searchPlaceholder");
  const [open, setOpen] = useState<OpenPanel>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const filtersBtnRef = useRef<HTMLButtonElement>(null);
  const sortBtnRef = useRef<HTMLButtonElement>(null);
  const dropdown = menu === "dropdown";

  const sortSection = filters.find((f) => f.id === "sort") ?? null;
  const filterSections = useMemo(
    () => filters.filter((f) => f.id !== "sort"),
    [filters],
  );
  const pinnedSections = useMemo(
    () => filterSections.filter((f) => f.pinned),
    [filterSections],
  );
  const sheetSections = useMemo(
    () => filterSections.filter((f) => !f.pinned),
    [filterSections],
  );

  const activeChips = useMemo(() => {
    return sheetSections
      .filter((section) => section.value !== "")
      .map((section) => {
        const option = section.options.find((o) => o.value === section.value);
        return {
          id: section.id,
          label: `${section.label}: ${option?.label ?? section.value}`,
          clear: () => section.onChange(""),
        };
      });
  }, [sheetSections]);

  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const activeCount = activeChips.length;
  const sortLabel =
    sortSection?.options.find((o) => o.value === sortSection.value)?.label ??
    t("common.sort");

  useEffect(() => {
    if (open !== "filters" || dropdown) return;
    const next: Record<string, string> = {};
    for (const section of sheetSections) {
      next[section.id] = section.value;
    }
    setDrafts(next);
    // Snapshot only when the sheet opens — live parent updates would wipe drafts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open && !dropdown) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(null);
      barRef.current?.querySelectorAll("details[open]").forEach((node) => {
        (node as HTMLDetailsElement).open = false;
      });
    }
    function onPointer(event: MouseEvent) {
      if (open !== "sort" && !dropdown) return;
      const node = event.target;
      if (node instanceof Node && barRef.current?.contains(node)) return;
      if (node instanceof Element && node.closest("[data-filter-drop]")) return;
      setOpen(null);
      barRef.current?.querySelectorAll("details[open]").forEach((node) => {
        (node as HTMLDetailsElement).open = false;
      });
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPointer);
    const prev = document.body.style.overflow;
    if (open === "filters" && !dropdown) document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPointer);
      document.body.style.overflow = prev;
    };
  }, [open, dropdown]);

  function clearAll() {
    for (const section of filterSections) {
      if (section.value !== "") section.onChange("");
    }
  }

  return (
    <div className="filter-bar" ref={barRef}>
      <div className="filter-bar-row">
        {leading}
        <label className="filter-search">
          <span className="filter-search-icon" aria-hidden>
            <IconSearch />
          </span>
          <input
            className="filter-search-input"
            placeholder={resolvedPlaceholder}
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
          />
          {query ? (
            <button
              type="button"
              className="filter-search-clear"
              aria-label={t("filter.clear")}
              onClick={() => onQueryChange("")}
            >
              ×
            </button>
          ) : null}
        </label>

        {pinnedSections.map((section) => (
          <Fragment key={section.id}>
            <PinnedSelect
              label={section.label}
              value={section.value}
              options={section.options}
              onChange={section.onChange}
            />
            {pinnedAfter?.id === section.id ? pinnedAfter.node : null}
          </Fragment>
        ))}

        {sheetSections.length > 0 || sortSection ? (
          <div className="filter-actions">
            {sheetSections.length > 0 ? (
              <div className="filter-menu">
                <button
                  ref={filtersBtnRef}
                  type="button"
                  className={`filter-pill${activeCount > 0 ? " is-active" : ""}${open === "filters" ? " is-open" : ""}`}
                  aria-haspopup="dialog"
                  aria-expanded={open === "filters"}
                  onClick={() => setOpen((v) => (v === "filters" ? null : "filters"))}
                >
                  <IconFilters />
                  <span>{t("common.filters")}</span>
                  {activeCount > 0 ? <span className="filter-badge">{activeCount}</span> : null}
                </button>
                {dropdown ? (
                  <FilterDrop
                    open={open === "filters"}
                    anchorRef={filtersBtnRef}
                    role="dialog"
                    label={t("common.filters")}
                  >
                    {sheetSections.map((section) => (
                      <Section
                        key={section.id}
                        label={section.label}
                        value={section.value}
                        options={section.options}
                        onPick={(value) => {
                          section.onChange(value);
                          setOpen(null);
                        }}
                      />
                    ))}
                  </FilterDrop>
                ) : null}
              </div>
            ) : null}

            {sortSection ? (
              <div className="filter-menu">
                <button
                  ref={sortBtnRef}
                  type="button"
                  className={`filter-pill${open === "sort" ? " is-open" : ""}`}
                  aria-haspopup="dialog"
                  aria-expanded={open === "sort"}
                  onClick={() => setOpen((v) => (v === "sort" ? null : "sort"))}
                >
                  <IconSort />
                  <span>{sortLabel}</span>
                </button>
                <FilterDrop
                  open={open === "sort"}
                  anchorRef={sortBtnRef}
                  role="dialog"
                  label={t("common.sort")}
                >
                  <Section
                    label={t("common.sort")}
                    value={sortSection.value}
                    options={sortSection.options}
                    onPick={(value) => {
                      sortSection.onChange(value);
                      setOpen(null);
                    }}
                  />
                </FilterDrop>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {activeChips.length > 0 ? (
        <div className="filter-chips" aria-label={t("common.filters")}>
          {activeChips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              className="filter-chip"
              onClick={chip.clear}
              title={t("filter.clear")}
            >
              <span>{chip.label}</span>
              <span aria-hidden>×</span>
            </button>
          ))}
          <button type="button" className="filter-link" onClick={clearAll}>
            {t("filter.clear")}
          </button>
        </div>
      ) : null}

      {!dropdown && open === "filters"
        ? createPortal(
            <Sheet title={t("common.filters")} onClose={() => setOpen(null)}>
              <div className="filter-sheet-body">
                {sheetSections.map((section) => (
                  <Section
                    key={section.id}
                    label={section.label}
                    value={drafts[section.id] ?? section.value}
                    options={section.options}
                    onPick={(value) =>
                      setDrafts((current) => ({ ...current, [section.id]: value }))
                    }
                  />
                ))}
              </div>
              <div className="filter-sheet-footer">
                <button
                  type="button"
                  className="filter-link"
                  disabled={
                    sheetSections.every((section) => (drafts[section.id] ?? "") === "")
                  }
                  onClick={() => {
                    const next: Record<string, string> = {};
                    for (const section of sheetSections) next[section.id] = "";
                    setDrafts(next);
                  }}
                >
                  {t("filter.clear")}
                </button>
                <button
                  type="button"
                  className="app-btn app-btn-primary"
                  onClick={() => {
                    for (const section of sheetSections) {
                      const value = drafts[section.id] ?? section.value;
                      if (value !== section.value) section.onChange(value);
                    }
                    setOpen(null);
                  }}
                >
                  {t("filter.apply")}
                </button>
              </div>
            </Sheet>,
            document.getElementById("root") ?? document.body,
          )
        : null}

    </div>
  );
}

function Sheet({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  return (
    <div className="filter-sheet-root" role="presentation">
      <button
        type="button"
        className="filter-sheet-backdrop"
        aria-label={t("common.close")}
        onClick={onClose}
      />
      <div
        className="filter-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="filter-sheet-handle" aria-hidden />
        <div className="filter-sheet-header">
          <h3 id={titleId} className="filter-sheet-title">
            {title}
          </h3>
          <button type="button" className="filter-link" onClick={onClose}>
            {t("common.close")}
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Section({
  label,
  value,
  options,
  onPick,
}: {
  label: string;
  value: string;
  options: FilterOption[];
  onPick: (value: string) => void;
}) {
  return (
    <section className="filter-section">
      <h4 className="filter-section-title">{label}</h4>
      <div className="filter-option-list" role="listbox" aria-label={label}>
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <button
              key={`${option.value}-${option.label}`}
              type="button"
              role="option"
              aria-selected={selected}
              className={`filter-option${selected ? " is-selected" : ""}`}
              onClick={() => onPick(option.value)}
            >
              <span>{option.label}</span>
              {selected ? <span className="filter-check">✓</span> : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function IconSearch() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8">
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 3.5 3.5" />
    </svg>
  );
}

function IconFilters() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M4 6h16M7 12h10M10 18h4" />
    </svg>
  );
}

function IconSort() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M8 6v12M8 6l-2.5 2.5M8 6l2.5 2.5" />
      <path d="M16 18V6M16 18l-2.5-2.5M16 18l2.5-2.5" />
    </svg>
  );
}
