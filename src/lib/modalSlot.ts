export function createModalSlot() {
  let closeCurrent: (() => void) | null = null;
  return {
    take(close: () => void) {
      if (closeCurrent && closeCurrent !== close) closeCurrent();
      closeCurrent = close;
    },
    release(close: () => void) {
      if (closeCurrent === close) closeCurrent = null;
    },
    close() {
      const close = closeCurrent;
      closeCurrent = null;
      close?.();
    },
  };
}

export const itemDetailSlot = createModalSlot();
