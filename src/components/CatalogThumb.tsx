type Props = {
  src?: string | null;
  alt?: string;
  onZoom?: (src: string) => void;
};

export function CatalogThumb({ src, alt = "", onZoom }: Props) {
  if (!src) {
    return <span className="stock-thumb stock-thumb-empty" aria-hidden />;
  }
  if (!onZoom) {
    return <img src={src} alt={alt} className="stock-thumb" />;
  }
  return (
    <button
      type="button"
      className="stock-thumb-btn"
      onClick={(event) => {
        event.stopPropagation();
        onZoom(src);
      }}
    >
      <img src={src} alt={alt} className="stock-thumb" />
    </button>
  );
}
