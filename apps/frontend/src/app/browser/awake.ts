/**
 * Keeps the screen on, as long as the page is seen, until it's let go: a
 * phone in a call shouldn't lock because nobody touches it. Browsers let go
 * of it whenever the page is hidden, so it's asked for again. One that can't
 * just locks as it always does.
 */
export function keepAwake(): () => void {
  let over = false;
  let lock: WakeLockSentinel | null = null;
  const ask = async () => {
    if (over || document.hidden || !('wakeLock' in navigator)) return;
    lock = await navigator.wakeLock.request('screen');
    if (over) void lock.release();
  };
  const seen = () => void ask().catch(() => undefined);
  document.addEventListener('visibilitychange', seen);
  seen();
  return () => {
    over = true;
    document.removeEventListener('visibilitychange', seen);
    void lock?.release().catch(() => undefined);
  };
}
