import {
  InMemoryLogRecordExporter,
  type ReadableLogRecord,
} from '@opentelemetry/sdk-logs';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
} from '@opentelemetry/sdk-metrics';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';
import { startTelemetry } from '../infrastructure/telemetry.js';

/**
 * Telemetry kept in memory rather than sent. It's the whole process's, so a
 * test file starts it once, before what it measures, and stops it at the end.
 */
export function recordTelemetry() {
  const spans = new InMemorySpanExporter();
  const metrics = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
  const logs = new InMemoryLogRecordExporter();
  const telemetry = startTelemetry(
    { endpoint: 'http://localhost', headers: {}, version: 'abc1234' },
    { spans, metrics, logs }
  );
  return {
    ...telemetry,
    /** Every span that has ended, oldest first. */
    async spans() {
      await telemetry.flush();
      return spans.getFinishedSpans();
    },
    async logs(): Promise<ReadableLogRecord[]> {
      await telemetry.flush();
      return logs.getFinishedLogRecords();
    },
    /** A metric as it stands: a value for each set of attributes. A histogram's is its count, beside its sum. */
    async metric(name: string) {
      await telemetry.flush();
      return (metrics.getMetrics().at(-1)?.scopeMetrics ?? [])
        .flatMap((scope) => scope.metrics)
        .filter(({ descriptor }) => descriptor.name === name)
        .flatMap(({ dataPoints }) =>
          dataPoints.map(({ attributes, value }) =>
            typeof value === 'number'
              ? { attributes, value }
              : { attributes, value: value.count, sum: value.sum }
          )
        );
    },
    /** All that would have left this process, as text, to look for what mustn't. */
    async everything() {
      await telemetry.flush();
      return JSON.stringify([
        spans
          .getFinishedSpans()
          .map(({ name, attributes, events, status }) => [
            name,
            attributes,
            events,
            status,
          ]),
        metrics.getMetrics().map(({ scopeMetrics }) => scopeMetrics),
        logs
          .getFinishedLogRecords()
          .map(({ body, attributes }) => [body, attributes]),
      ]);
    },
  };
}
