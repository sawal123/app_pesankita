/** Coalesce realtime, polling, and resume events without overlapping requests. */
export function createRefreshQueue(refresh: () => Promise<unknown> | void) {
  let disposed = false;
  let pending = false;
  let running: Promise<void> | null = null;

  const request = (): Promise<void> => {
    if (disposed) return Promise.resolve();
    pending = true;
    if (!running) {
      running = Promise.resolve().then(async () => {
        try {
          while (!disposed && pending) {
            pending = false;
            await refresh();
          }
        } finally {
          // Release synchronously with the drain, before another microtask can
          // mistake a completed refresh for an in-flight one and lose its event.
          running = null;
        }
      });
    }
    return running;
  };

  return {
    request,
    dispose() {
      disposed = true;
      pending = false;
    },
  };
}
