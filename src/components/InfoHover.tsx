import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export function InfoHover({ text }: { text: string; children?: ReactNode }) {
  const iconRef = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);

  function place(node: HTMLSpanElement | null) {
    const icon = iconRef.current;
    if (!node || !icon) return;
    const r = icon.getBoundingClientRect();
    const tw = node.offsetWidth;
    const th = node.offsetHeight;
    const pad = 8;
    const sidebarRight =
      document.querySelector("aside")?.getBoundingClientRect().right ?? pad;
    const maxW = Math.max(160, window.innerWidth - sidebarRight - pad * 2);
    node.style.maxWidth = `${Math.min(384, maxW)}px`;
    const width = Math.min(tw, maxW);
    let left = r.left + r.width / 2 - width / 2;
    left = Math.max(sidebarRight + pad, Math.min(left, window.innerWidth - width - pad));
    let top = r.bottom + pad;
    if (top + th > window.innerHeight - pad) {
      top = Math.max(pad, r.top - th - pad);
    }
    node.style.left = `${left}px`;
    node.style.top = `${top}px`;
  }

  return (
    <>
      <span
        ref={iconRef}
        className="info-hover"
        aria-label={text}
        role="img"
        tabIndex={0}
        onMouseEnter={() => setOpen(true)}
        onFocus={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onBlur={() => setOpen(false)}
      >
        <span className="info-hover-icon">i</span>
      </span>
      {open
        ? createPortal(
            <span ref={place} className="info-hover-text" role="tooltip">
              {text}
            </span>,
            document.body,
          )
        : null}
    </>
  );
}
