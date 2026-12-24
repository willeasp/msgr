/*
 * What the dashboard and the alerts ask Prometheus, in the same words. The
 * free instance sleeps, so each process lives for minutes, counts from zero
 * under an id of its own, and is often gone after its first few answers.
 */

/** Only this app's: `ours('msgr_sockets')`, with more labels after a comma. */
export const ours = (metric, labels = '') => `${metric}{job="msgr"${labels}}`;

/**
 * Exactly what a counter counted during each `window`, for each `by`: what
 * each process reached, less where it stood as the window began. Prometheus's
 * own `increase` and `rate` miss what a process counted before its first
 * sample, such as the slow first answer after waking up, and guess beyond its
 * last.
 */
export const counted = (series, { window, by = [] }) => {
  const reached = `max_over_time(${series}[${window}])`;
  return `sum by (${by.join(
    ', '
  )}) (${reached} - (${series} offset ${window} or ${reached} * 0))`;
};

/** How long the quickest `share` took at most, during each `window`, for each `by`. */
export const quickest = (share, histogram, { window, by = [], labels }) =>
  `histogram_quantile(${share}, ${counted(ours(`${histogram}_bucket`, labels), {
    window,
    by: ['le', ...by],
  })})`;

export const OPERATION = 'msgr_operation_duration_seconds';

/** Render's free instance ends a server that needs more. */
export const MEMORY_LIMIT = 512 * 1024 * 1024;
export const memoryUsed = `max(${ours(
  'process_memory_usage_bytes'
)}) / ${MEMORY_LIMIT}`;

/** From where the dashboard shows red, and an alert says so. */
export const TOO_MUCH = { memory: 0.85, seconds: 3 };
