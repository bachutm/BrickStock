import { createPortal } from "react-dom";
import { useLayoutEffect, useState, type ReactNode } from "react";

export function FilterDrop({
  open,
  anchorRef,
  role,
  label,
  className,
  children,
}: {
  open: boolean;
  anchorRef: { current: HTMLElement | null };
  role?: string;
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  const [box, setBox] = useState<{ top: number; left: number; minWidth: number } | null>(
    null,
  );

  useLayoutEffect(() => {
    if (!open) {
      setBox(null);
      return;
    }
    function place() {
      const el = anchorRef.current;
      if (!el || el.closest("[hidden]")) {
        setBox(null);
        return;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        setBox(null);
        return;
      }
      const width = Math.max(rect.width, 192);
      let left = rect.left;
      if (left + width > window.innerWidth - 8) {
        left = Math.max(8, window.innerWidth - width - 8);
      }
      const below = rect.bottom + 4;
      const maxH = Math.min(352, window.innerHeight * 0.7);
      const top =
        below + 80 > window.innerHeight ? Math.max(8, rect.top - maxH - 4) : below;
      setBox({ top, left, minWidth: rect.width });
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    const observer = new MutationObserver(place);
    observer.observe(document.body, {
      attributes: true,
      subtree: true,
      attributeFilter: ["hidden"],
    });
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      observer.disconnect();
    };
  }, [open, anchorRef]);

  if (!open || !box) return null;
  return createPortal(
    <div
      data-filter-drop=""
      className={`filter-drop${className ? ` ${className}` : ""}`}
      role={role}
      aria-label={label}
      style={{
        position: "fixed",
        top: box.top,
        left: box.left,
        minWidth: box.minWidth,
        marginTop: 0,
        zIndex: 80,
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
