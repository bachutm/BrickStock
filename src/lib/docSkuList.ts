export const DOC_LINE_PREVIEW = 3;

export function compactDocLines<T>(lines: T[]): { shown: T[]; extra: number } {
  if (lines.length <= DOC_LINE_PREVIEW) {
    return { shown: lines, extra: 0 };
  }
  return { shown: lines.slice(0, DOC_LINE_PREVIEW), extra: lines.length - DOC_LINE_PREVIEW };
}
