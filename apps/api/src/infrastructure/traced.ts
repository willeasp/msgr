import { context, metrics, SpanStatusCode, trace } from '@opentelemetry/api';
import type { Repositories } from '../application/ports.js';

/** A port whose every function can be waited for. */
type AsyncPort<T> = {
  readonly [K in keyof T]: (...args: never[]) => Promise<unknown>;
};

/**
 * `port`, with every call to it timed: how long it took and how it went, as a
 * metric, and as a span of the request it was made for. Never what it was
 * given or gave, which is people's (ADR 0021). It costs next to nothing while
 * telemetry is off.
 *
 * Wrap it once telemetry has started: what measures before then never does.
 */
export function traced<T extends AsyncPort<T>>(name: string, port: T): T {
  const tracer = trace.getTracer('msgr');
  const duration = metrics
    .getMeter('msgr')
    .createHistogram('msgr.port.duration', {
      description: 'Calls to the database, GIPHY, push services and the like',
      unit: 's',
    });

  const timed =
    (operation: string, call: (...args: unknown[]) => Promise<unknown>) =>
    async (...args: unknown[]) => {
      // Only as part of a request still being answered. What the live feed
      // looks up for each of its events would be a trace of its own, and a
      // call's note would have the request that started the call last as long.
      const span = trace.getActiveSpan()?.isRecording()
        ? tracer.startSpan(`${name}.${operation}`)
        : null;
      const within = span
        ? trace.setSpan(context.active(), span)
        : context.active();
      const start = performance.now();
      let error: string | null = null;
      try {
        const result = await context.with(within, () => call(...args));
        error = errorIn(result);
        return result;
      } catch (thrown) {
        error = thrown instanceof Error ? thrown.name : 'unknown';
        throw thrown;
      } finally {
        const outcome = error === null ? {} : { 'error.type': error };
        duration.record((performance.now() - start) / 1000, {
          port: name,
          operation,
          ...outcome,
        });
        span?.setAttributes(outcome);
        if (error !== null) span?.setStatus({ code: SpanStatusCode.ERROR });
        span?.end();
      }
    };

  return Object.fromEntries(
    Object.entries<(...args: unknown[]) => Promise<unknown>>(port as never).map(
      ([operation, call]) => [operation, timed(operation, call)]
    )
  ) as unknown as T;
}

/** The `DomainError`'s type, for a `Result` that isn't ok; null for anything else. */
function errorIn(value: unknown): string | null {
  if (typeof value !== 'object' || value === null) return null;
  const { ok, error } = value as { ok?: unknown; error?: { type?: unknown } };
  return ok === false && typeof error?.type === 'string' ? error.type : null;
}

/** Every repository, traced: `db.messages`, `db.chats`, … */
export const tracedRepositories = (repositories: Repositories) =>
  Object.fromEntries(
    Object.entries(repositories).map(([name, repository]) => [
      name,
      traced(`db.${name}`, repository),
    ])
  ) as unknown as Repositories;
