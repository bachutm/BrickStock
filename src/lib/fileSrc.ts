import { convertFileSrc } from "@tauri-apps/api/core";

const cache = new Map<string, string>();

export function fileSrc(path: string | null | undefined): string | null {
  if (!path) return null;
  const hit = cache.get(path);
  if (hit) return hit;
  try {
    const src = convertFileSrc(path);
    cache.set(path, src);
    return src;
  } catch {
    return null;
  }
}
