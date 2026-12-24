import {
  context,
  diag,
  logs,
  metrics,
  SeverityNumber,
  trace,
  type Logger,
} from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-proto';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-proto';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import { CompressionAlgorithm } from '@opentelemetry/otlp-exporter-base';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  BatchLogRecordProcessor,
  LoggerProvider,
  type LogRecordExporter,
} from '@opentelemetry/sdk-logs';
import {
  AggregationType,
  InstrumentType,
  MeterProvider,
  PeriodicExportingMetricReader,
  type PushMetricExporter,
} from '@opentelemetry/sdk-metrics';
import {
  BatchSpanProcessor,
  TracerProvider,
  type SpanExporter,
} from '@opentelemetry/sdk-trace';
import { randomUUID } from 'node:crypto';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { setTimeout } from 'node:timers/promises';

/*
 * Sends metrics, traces and logs to an OpenTelemetry endpoint (ADR 0022).
 * Everything that measures speaks to OpenTelemetry's API, which does nothing
 * until this file gives it somewhere to send: only main.ts loads it, and only
 * when there is one, since the SDK takes over a second to load on the free
 * instance's sliver of CPU.
 */

export interface Telemetry {
  /** Sends what's been measured so far, now rather than within the minute. Never rejects. */
  flush(): Promise<void>;
  /** Sends what's left and stops, within a few seconds even if nobody answers. Never rejects. */
  stop(): Promise<void>;
}

/** Where to send it: see `Config.telemetry`. */
export interface TelemetryDestination {
  readonly endpoint: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly version: string | null;
}

/** Where each signal goes: over OTLP in production, into memory in tests. */
export interface Exporters {
  readonly spans: SpanExporter;
  readonly metrics: PushMetricExporter;
  readonly logs: LogRecordExporter;
}

/** One sample a minute is what Grafana Cloud's free plan counts a series as. */
const METRICS_EVERY_MS = 60_000;
/** From a quick query to a sleeping database waking up. */
const SECONDS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
/** How often to see whether the event loop is held up. */
const LOOK_EVERY_MS = 50;
/** A stop waits no longer: the host kills a process that won't end. */
const STOP_WITHIN_MS = 5_000;
/** Longer than any stack trace worth reading. */
const MAX_TEXT = 8_192;

/** To an OTLP endpoint, such as Grafana Cloud's. */
function otlpExporters({ endpoint, headers }: TelemetryDestination): Exporters {
  const to = (signal: string) => ({
    url: `${endpoint}/v1/${signal}`,
    headers: { ...headers },
    // Every series goes again each minute, and the host counts what's sent.
    compression: CompressionAlgorithm.GZIP,
  });
  return {
    spans: new OTLPTraceExporter(to('traces')),
    metrics: new OTLPMetricExporter(to('metrics')),
    logs: new OTLPLogExporter(to('logs')),
  };
}

export function startTelemetry(
  to: TelemetryDestination,
  exporters: Exporters = otlpExporters(to)
): Telemetry {
  // Before the console is copied, or a failure to send would be one more
  // thing to send.
  const write = console.warn;
  const complain = (problem: string) =>
    write.call(console, `Telemetry: ${briefly(problem)}`);
  const silent = () => undefined;
  diag.setLogger({
    error: complain,
    warn: complain,
    info: silent,
    debug: silent,
    verbose: silent,
  });

  const resource = resourceFromAttributes({
    'service.name': 'msgr',
    // Two instances overlap while one deploy takes over from another.
    'service.instance.id': randomUUID(),
    ...(to.version && { 'service.version': to.version }),
  });
  const tracerProvider = new TracerProvider({
    resource,
    spanProcessors: [new BatchSpanProcessor({ exporter: exporters.spans })],
  });
  const meterProvider = new MeterProvider({
    resource,
    views: [
      {
        instrumentType: InstrumentType.HISTOGRAM,
        instrumentUnit: 's',
        aggregation: {
          type: AggregationType.EXPLICIT_BUCKET_HISTOGRAM,
          options: { boundaries: SECONDS },
        },
      },
    ],
    readers: [
      new PeriodicExportingMetricReader({
        exporter: exporters.metrics,
        exportIntervalMillis: METRICS_EVERY_MS,
      }),
    ],
  });
  const loggerProvider = new LoggerProvider({
    resource,
    processors: [new BatchLogRecordProcessor({ exporter: exporters.logs })],
  });

  context.setGlobalContextManager(
    new AsyncLocalStorageContextManager().enable()
  );
  trace.setGlobalTracerProvider(tracerProvider);
  metrics.setGlobalMeterProvider(meterProvider);
  logs.setGlobalLoggerProvider(loggerProvider);

  const stopMeasuring = measureProcess();
  const restoreConsole = copyConsole(logs.getLogger('msgr'));

  const providers = [tracerProvider, meterProvider, loggerProvider];
  return {
    flush: () => within(providers.map((provider) => provider.forceFlush())),
    async stop() {
      restoreConsole();
      await within(providers.map((provider) => provider.shutdown()));
      stopMeasuring();
      for (const api of [trace, metrics, logs, context, diag]) api.disable();
    },
  };
}

/** The SDK hands errors over as JSON, stack and all; its words are enough. */
function briefly(problem: string): string {
  try {
    const { message } = JSON.parse(problem) as { message?: unknown };
    return typeof message === 'string' ? message : problem;
  } catch {
    return problem;
  }
}

/** Waits for all of them, failed or not, but only so long. */
async function within(work: readonly Promise<unknown>[]): Promise<void> {
  await Promise.race([
    Promise.allSettled(work),
    setTimeout(STOP_WITHIN_MS, undefined, { ref: false }),
  ]);
}

/** The free instance has 512 MB and a tenth of a CPU: how near the edge we are. */
function measureProcess(): () => void {
  const meter = metrics.getMeter('msgr');
  const rss = meter.createObservableGauge('process.memory.usage', {
    description: 'Memory the process holds, all told',
    unit: 'By',
  });
  const heap = meter.createObservableGauge('process.memory.heap', {
    description: 'Of which JavaScript’s own objects',
    unit: 'By',
  });
  const cpu = meter.createObservableCounter('process.cpu.time', {
    description: 'CPU time spent; its rate is how much of a CPU is in use',
    unit: 's',
  });
  const uptime = meter.createObservableGauge('process.uptime', {
    description: 'Time since the process started',
    unit: 's',
  });
  const blocked = meter.createObservableGauge('process.event_loop.delay', {
    description:
      'The longest anything waited for the event loop since last time',
    unit: 's',
  });

  const loop = monitorEventLoopDelay({ resolution: LOOK_EVERY_MS });
  loop.enable();
  meter.addBatchObservableCallback(
    (result) => {
      const memory = process.memoryUsage();
      const { user, system } = process.cpuUsage();
      result.observe(rss, memory.rss);
      result.observe(heap, memory.heapUsed);
      result.observe(cpu, (user + system) / 1e6);
      result.observe(uptime, process.uptime());
      // It has the time between two looks, which is all there is when idle.
      result.observe(
        blocked,
        Math.max(0, loop.max / 1e9 - LOOK_EVERY_MS / 1e3)
      );
      loop.reset();
    },
    [rss, heap, cpu, uptime, blocked]
  );
  return () => loop.disable();
}

const LEVELS = [
  ['log', SeverityNumber.INFO],
  ['warn', SeverityNumber.WARN],
  ['error', SeverityNumber.ERROR],
] as const;

/**
 * Sends what's written to the console too, under the trace it was written in.
 * Only its words and its errors' stacks: an error's other properties may hold
 * more than it says (a push's endpoint, a query's values).
 */
function copyConsole(logger: Logger): () => void {
  const restore = LEVELS.map(([method, severityNumber]) => {
    const write = console[method];
    console[method] = (...said: unknown[]) => {
      write.apply(console, said);
      const errors = said.filter((one) => one instanceof Error);
      logger.emit({
        severityNumber,
        severityText: SeverityNumber[severityNumber],
        body: anonymous(said.map(words).filter(Boolean).join(' ')),
        attributes: {
          ...(errors[0] && {
            'exception.type': errors[0].name,
            'exception.stacktrace': anonymous(errors.map(stackOf).join('\n')),
          }),
        },
      });
    };
    return () => {
      console[method] = write;
    };
  });
  return () => restore.forEach((undo) => undo());
}

const words = (said: unknown): string =>
  said instanceof Error
    ? `${said.name}: ${tellable(said)}`
    : typeof said === 'string'
    ? said
    : '';

/**
 * An error's words, less what people wrote. Prisma quotes the query it was
 * given and Postgres the row it refused: messages, names, password hashes. Of
 * theirs goes only which call it was, with Postgres's code or Prisma's last
 * line, which names a field or the server but never a value. GraphQL quotes a
 * value it couldn't send, after a colon.
 */
function tellable({ name, message }: Error): string {
  if (name === 'GraphQLError') return message.split(': ')[0] ?? '';
  if (!name.startsWith('PrismaClient')) return message;
  const call = /`prisma\.[\w$.]+\(\)`/.exec(message)?.[0] ?? 'Prisma';
  const refused = /\bcode: ["`](\w{5})["`]/i.exec(message)?.[1];
  const last = message.trimEnd().split('\n').at(-1);
  return `${call}: ${refused ? `Postgres refused it, ${refused}` : last}`;
}

/** Where it happened, and what caused it: `fetch failed` says nothing by itself. */
const stackOf = (error: Error): string => {
  const { stack = '', message } = error;
  // What's before the frames is the message, as the error had it.
  const frames = stack.slice(stack.indexOf(message) + message.length);
  return [
    words(error) + (stack.includes(message) ? frames : ''),
    words(error.cause),
  ]
    .filter(Boolean)
    .join('\nCaused by ');
};

/**
 * Less every email address and id. An address is whatever we'd take for one,
 * and whatever touches it, but for a stack's `node_modules/@apollo/…`; looked
 * for only from where a word starts, so a long one takes no time. An id is
 * Prisma's or a message's own.
 */
const anonymous = (text: string): string =>
  shortened(text)
    .replace(/(?<![^\s@])[^\s@]+(?<!node_modules\/)@[^\s@]+/g, '(an email)')
    .replace(
      /\bc[a-z0-9]{24}\b|\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b/g,
      '(an id)'
    );

/** Cut between words, so that half an address or id is never left at the end. */
function shortened(text: string): string {
  if (text.length <= MAX_TEXT) return text;
  const end = Math.max(
    text.lastIndexOf(' ', MAX_TEXT),
    text.lastIndexOf('\n', MAX_TEXT)
  );
  return text.slice(0, Math.max(end, 0));
}
