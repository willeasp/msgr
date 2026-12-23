import { trace } from '@opentelemetry/api';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordTelemetry } from '../testing/telemetry.js';
import { startTelemetry } from './telemetry.js';

const silence = () =>
  (['log', 'warn', 'error'] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => undefined)
  );

describe('telemetry', () => {
  afterEach(() => vi.restoreAllMocks());

  it('sends what is written to the console too, under the trace it was written in', async () => {
    const [, , error] = silence();
    const telemetry = recordTelemetry();

    console.log('Database up to date');
    const traceId = trace
      .getTracer('test')
      .startActiveSpan('request', (span) => {
        const lost = new Error('fetch failed', {
          cause: new Error('connect ECONNREFUSED'),
        });
        console.error('A push failed', lost);
        span.end();
        return span.spanContext().traceId;
      });

    const [plain, failure] = await telemetry.logs();
    expect(plain).toMatchObject({
      severityText: 'INFO',
      body: 'Database up to date',
      attributes: {},
    });
    expect(failure).toMatchObject({
      severityText: 'ERROR',
      body: 'A push failed Error: fetch failed',
      attributes: { 'exception.type': 'Error' },
      spanContext: { traceId },
    });
    const stack = failure?.attributes['exception.stacktrace'];
    expect(stack).toContain('telemetry.test.ts');
    expect(stack).toContain('Caused by Error: connect ECONNREFUSED');
    // The console still says it all.
    expect(error).toHaveBeenCalledWith('A push failed', expect.any(Error));
    await telemetry.stop();
  });

  it("sends an error's words and stack, but no one's email and nothing else it holds", async () => {
    silence();
    const telemetry = recordTelemetry();

    console.error(
      Object.assign(new Error('No room for ada.l+x@mail.example.com'), {
        endpoint: 'https://push.example/secret',
      }),
      { password: 'secret' }
    );

    const sent = await telemetry.everything();
    expect(sent).toContain('No room for (an email)');
    expect(sent).not.toContain('ada');
    expect(sent).not.toContain('secret');
    await telemetry.stop();
  });

  it('measures the process, and leaves the console as it found it', async () => {
    const written = console.error;
    const telemetry = recordTelemetry();

    expect(console.error).not.toBe(written);
    const [memory] = await telemetry.metric('process.memory.usage');
    expect(memory?.value).toBeGreaterThan(1e6);
    const [uptime] = await telemetry.metric('process.uptime');
    expect(uptime?.value).toBeGreaterThan(0);
    await telemetry.stop();
    expect(console.error).toBe(written);
  });

  it('posts each signal to its own path with the headers it was given', async () => {
    const asked: { path?: string; authorization?: string }[] = [];
    const grafana = createServer((req, res) => {
      asked.push({
        path: req.url,
        authorization: req.headers.authorization,
      });
      req.resume().on('end', () => res.end());
    });
    await new Promise<void>((done) => grafana.listen(0, done));
    const { port } = grafana.address() as AddressInfo;
    silence();

    const telemetry = startTelemetry({
      endpoint: `http://localhost:${port}/otlp`,
      headers: { Authorization: 'Basic abc' },
      version: null,
    });
    trace.getTracer('test').startSpan('request').end();
    console.log('Hello');
    await telemetry.stop();
    grafana.close();

    expect(asked).toHaveLength(3);
    expect(asked).toEqual(
      expect.arrayContaining(
        ['traces', 'metrics', 'logs'].map((signal) => ({
          path: `/otlp/v1/${signal}`,
          authorization: 'Basic abc',
        }))
      )
    );
  });

  it('says so when it is refused, without its token, and never fails the app', async () => {
    const refusing = createServer((req, res) => {
      req.resume().on('end', () => res.writeHead(401).end('no such token'));
    });
    await new Promise<void>((done) => refusing.listen(0, done));
    const { port } = refusing.address() as AddressInfo;
    const [, warn] = silence();

    const telemetry = startTelemetry({
      endpoint: `http://localhost:${port}`,
      headers: { Authorization: 'Basic very-secret' },
      version: null,
    });
    await telemetry.flush();
    await telemetry.stop();
    refusing.close();

    const said = warn?.mock.calls.flat().map(String) ?? [];
    expect(said[0]).toMatch(/^Telemetry: .*Unauthorized\)$/);
    expect(said.join()).not.toContain('very-secret');
  });
});
