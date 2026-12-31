type Listener = (hidden: boolean) => void;

let hiddenToPanel = false;
const listeners = new Set<Listener>();

export function isDownloadHiddenToPanel(): boolean {
  return hiddenToPanel;
}

export function setDownloadHiddenToPanel(value: boolean): void {
  hiddenToPanel = value;
  for (const listener of listeners) listener(hiddenToPanel);
}

export function subscribeDownloadUi(listener: Listener): () => void {
  listeners.add(listener);
  listener(hiddenToPanel);
  return () => {
    listeners.delete(listener);
  };
}
