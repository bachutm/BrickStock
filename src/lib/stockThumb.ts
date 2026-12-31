/** Miniatura: wybrana grafika, potem katalog, potem zdjęcie egzemplarza. */
export function stockThumbSrc(opts: {
  chosenSrc: string | null;
  catalogSrc: string | null;
  catalogFailed: boolean;
  userSrc: string | null;
  placeholder: string;
}): string {
  if (opts.chosenSrc) return opts.chosenSrc;
  if (opts.catalogSrc && !opts.catalogFailed) return opts.catalogSrc;
  if (opts.userSrc) return opts.userSrc;
  return opts.placeholder;
}
