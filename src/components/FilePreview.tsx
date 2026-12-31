import { createPortal } from "react-dom";
import { useEffect, useMemo } from "react";
import { useI18n } from "../i18n";

export type FilePreviewData = {
  fileName: string;
  mimeType: string;
  dataBase64: string;
};

function bytesFromBase64(dataBase64: string): Uint8Array {
  const binary = atob(dataBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function FilePreview({
  file,
  onClose,
}: {
  file: FilePreviewData;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const kind = file.mimeType.startsWith("image/")
    ? "image"
    : file.mimeType === "application/pdf"
      ? "pdf"
      : file.mimeType.startsWith("text/")
        ? "text"
        : "none";
  const blobUrl = useMemo(() => {
    if (kind !== "image" && kind !== "pdf") return null;
    const bytes = bytesFromBase64(file.dataBase64);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: file.mimeType });
    return URL.createObjectURL(blob);
  }, [file.dataBase64, file.mimeType, kind]);
  const text = useMemo(() => {
    if (kind !== "text") return "";
    return new TextDecoder().decode(bytesFromBase64(file.dataBase64));
  }, [file.dataBase64, kind]);

  useEffect(() => {
    return () => {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [blobUrl]);

  return createPortal(
    <div
      className="paper-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={file.fileName}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="wz-toolbar">
        <span className="file-preview-name">{file.fileName}</span>
        <button type="button" className="app-btn app-btn-secondary" onClick={onClose}>
          {t("common.close")}
        </button>
      </div>
      {kind === "image" && blobUrl ? (
        <img src={blobUrl} alt={file.fileName} className="file-preview-image" />
      ) : null}
      {kind === "pdf" && blobUrl ? (
        <iframe className="paper-sheet" title={file.fileName} src={blobUrl} />
      ) : null}
      {kind === "text" ? <pre className="file-preview-text">{text}</pre> : null}
      {kind === "none" ? <p className="file-preview-text">{t("docs.previewNone")}</p> : null}
    </div>,
    document.body,
  );
}
