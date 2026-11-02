/**
 * A server-wide bound on concurrent image decodes (admin-catalog-import spec "Images"): at most `limit` run at once
 * across every request in this process, the rest wait their turn in order.
 */
export function createGate(limit: number) {
  let active = 0;
  let peak = 0;
  const waiting: (() => void)[] = [];
  const release = () => {
    active -= 1;
    waiting.shift()?.();
  };
  return {
    async run<T>(work: () => Promise<T>): Promise<T> {
      if (active >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
      active += 1;
      peak = Math.max(peak, active);
      try {
        return await work();
      } finally {
        release();
      }
    },
    /** The most that ever ran at once (for tests). */
    get peak() {
      return peak;
    },
  };
}

export const IMPORT_DECODE_LIMIT = 4;
export const importDecodeGate = createGate(IMPORT_DECODE_LIMIT);
