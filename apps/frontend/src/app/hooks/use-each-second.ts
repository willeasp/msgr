import { useEffect, useState } from 'react';

/**
 * What `read` says, asked at once and each second after; null without it.
 * For figures that only ever change with time (how long a call has been, what
 * it costs), which no clock on the wall shows, so it isn't `useClock`'s.
 */
export function useEachSecond<T>(read: (() => T) | null): T | null {
  const [figures, setFigures] = useState<T | null>(null);
  useEffect(() => {
    if (!read) return;
    const ask = () => setFigures(() => read());
    ask();
    const timer = setInterval(ask, 1000);
    return () => clearInterval(timer);
  }, [read]);
  return read && figures;
}
