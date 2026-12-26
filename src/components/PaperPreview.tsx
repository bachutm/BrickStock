import { createPortal } from "react-dom";
import { useI18n } from "../i18n";

export function PaperPreview({
  title,
  html,
  printLabel,
  onPrint,
  onClose,
}: {
  title: string;
  html: string;
  printLabel: string;
  onPrint: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return createPortal(
    <div
      className="paper-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="wz-toolbar">
        <button type="button" className="app-btn app-btn-primary" onClick={onPrint}>
          {printLabel}
        </button>
        <button type="button" className="app-btn app-btn-secondary" onClick={onClose}>
          {t("common.close")}
        </button>
      </div>
      <iframe className="paper-sheet" title={title} srcDoc={html} />
    </div>,
    document.body,
  );
}
