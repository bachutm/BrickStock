const KEY = "lego-warehouse-window-mode";

export const WINDOW_MODES = ["windowed", "fullscreen", "exclusive"] as const;
export type WindowMode = (typeof WINDOW_MODES)[number];

export function isWindowMode(value: string): value is WindowMode {
  return (WINDOW_MODES as readonly string[]).includes(value);
}

export function loadWindowMode(): WindowMode {
  const raw = localStorage.getItem(KEY);
  return raw && isWindowMode(raw) ? raw : "fullscreen";
}

export function saveWindowMode(mode: WindowMode): void {
  localStorage.setItem(KEY, mode);
}

export function nextWindowMode(mode: WindowMode): WindowMode {
  if (mode === "windowed") return "fullscreen";
  if (mode === "fullscreen") return "exclusive";
  return "fullscreen";
}

export async function applyWindowMode(mode: WindowMode): Promise<void> {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  const win = getCurrentWindow();
  if (mode === "exclusive") {
    await win.setFullscreen(true);
    return;
  }
  await win.setFullscreen(false);
  if (mode === "fullscreen") await win.maximize();
  else await win.unmaximize();
}
