import type { Clock, Throttle } from '../application/ports.js';

/**
 * So that made-up keys can't fill the memory. Past it the oldest is let go,
 * which costs whoever makes them this many tries for each key let go early.
 */
const MAX_KEYS = 50_000;

/**
 * Fixed windows per key, in this process's memory: enough for msgr, which
 * runs as one instance (see `createPubSubMessageEvents`).
 */
export function createMemoryThrottle({
  limit,
  windowMs,
  clock,
}: {
  readonly limit: number;
  readonly windowMs: number;
  readonly clock: Clock;
}): Throttle {
  // In the order they started, so those over are always the first.
  const windows = new Map<string, { start: number; count: number }>();

  return {
    attempt(key) {
      const now = clock().getTime();
      for (const [old, { start }] of windows) {
        if (now - start < windowMs) break;
        windows.delete(old);
      }

      const window = windows.get(key);
      if (!window) {
        const [oldest] = windows.keys();
        if (windows.size >= MAX_KEYS && oldest !== undefined) {
          windows.delete(oldest);
        }
        windows.set(key, { start: now, count: 1 });
        return true;
      }
      window.count += 1;
      return window.count <= limit;
    },
  };
}
