import { metrics } from '@opentelemetry/api';
import type { CountCall } from '../application/ports.js';

/**
 * Counts calls and the time people talked, as metrics (ADR 0022). Make it once
 * telemetry has started: what measures before then never does.
 */
export function callCounter(): CountCall {
  const meter = metrics.getMeter('msgr');
  const calls = meter.createCounter('msgr.calls', {
    description: 'Calls that are over, by how they went',
  });
  const time = meter.createCounter('msgr.call.time', {
    description: 'How long calls lasted, from when someone answered',
    unit: 's',
  });
  return (outcome, seconds) => {
    calls.add(1, { outcome });
    time.add(seconds);
  };
}
