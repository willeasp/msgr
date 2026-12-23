import { useEffect, useState } from 'react';

/**
 * Milliseconds since `since`, by `performance.now()`, anew each second; null
 * without one. Time passed, which no clock on the wall shows, so it isn't
 * `useClock`'s.
 */
export function useElapsed(since: number | null): number | null {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (since === null) return;
    const read = () => setElapsed(performance.now() - since);
    read();
    const timer = setInterval(read, 1000);
    return () => clearInterval(timer);
  }, [since]);
  return since === null ? null : elapsed;
}
