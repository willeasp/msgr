import { trace } from '@opentelemetry/api';
import { GraphQLError } from 'graphql';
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

  it('takes out every address we would sign someone up with, and leaves stacks be', async () => {
    silence();
    const telemetry = recordTelemetry();

    const failed = new Error(
      "No room for o'brien@example.com, anna@exämple or a/da/@example"
    );
    failed.stack = `Error: ${failed.message}
    at run (/app/node_modules/@apollo/server/x.js:1:2)`;
    console.error(failed);
    // Too long to send whole: never cut in the middle of an address.
    console.log(`${'x '.repeat(4_094)}${'ada'.repeat(9)}@example.com`);

    const [error, long] = await telemetry.logs();
    expect(error?.body).toBe(
      'Error: No room for (an email) (an email) or (an email)'
    );
    expect(error?.attributes['exception.stacktrace']).toContain(
      '/node_modules/@apollo/server/x.js:1:2'
    );
    expect(String(long?.body)).toHaveLength(8_187);
    expect(long?.body).not.toContain('ada');
    await telemetry.stop();
  });

  it("says which of the database's calls failed and how, never what it was given", async () => {
    silence();
    const telemetry = recordTelemetry();
    // As Prisma 6 says them, in production too.
    const prismaError = (name: string, message: string) => {
      const error = new Error(message);
      Object.defineProperty(error, 'name', { value: `PrismaClient${name}` });
      error.stack = `${error.name}: ${message}\n    at send (/app/x.js:1:2)`;
      return error;
    };
    const failures = [
      prismaError(
        'ValidationError',
        '\nInvalid `prisma.user.create()` invocation:\n\n{\n  data: {\n    name: "Ada Secret",\n+   email: String\n  }\n}\n\nArgument `email` is missing.'
      ),
      prismaError(
        'UnknownRequestError',
        '\nInvalid `prisma.message.create()` invocation:\n\n\nError occurred during query execution:\nConnectorError(ConnectorError { user_facing_error: None, kind: QueryError(PostgresError { code: "23514", message: "new row for relation \\"Message\\" violates check constraint \\"Message_body_check\\"", severity: "ERROR", detail: Some("Failing row contains (cm1, Meet Secret\n    at eight, null)."), column: None, hint: None }), transient: false })'
      ),
      prismaError(
        'KnownRequestError',
        '\nInvalid `prisma.$queryRaw()` invocation:\n\n\nRaw query failed. Code: `22P02`. Message: `ERROR: invalid input syntax for type integer: "Secret"`'
      ),
      prismaError(
        'InitializationError',
        "\nInvalid `prisma.user.findMany()` invocation:\n\n\nCan't reach database server at `db.example:5432`\n\nPlease make sure your database server is running at `db.example:5432`."
      ),
    ];
    for (const failure of failures) console.error(failure);

    const sent = await telemetry.logs();
    expect(sent.map(({ body }) => body)).toEqual([
      'PrismaClientValidationError: `prisma.user.create()`: Argument `email` is missing.',
      'PrismaClientUnknownRequestError: `prisma.message.create()`: Postgres refused it, 23514',
      'PrismaClientKnownRequestError: `prisma.$queryRaw()`: Postgres refused it, 22P02',
      'PrismaClientInitializationError: `prisma.user.findMany()`: Please make sure your database server is running at `db.example:5432`.',
    ]);
    for (const { body, attributes } of sent) {
      expect(attributes['exception.stacktrace']).toBe(
        `${String(body)}\n    at send (/app/x.js:1:2)`
      );
    }
    expect(await telemetry.everything()).not.toContain('Secret');
    await telemetry.stop();
  });

  it('takes out ids, Prisma’s and a message’s own', async () => {
    silence();
    const telemetry = recordTelemetry();
    console.error(new Error('Dangling reference: cmy0rchek00047d05x8q9kv9e'));
    console.error('Lost', '3f0e1c2a-9b1d-4c3e-8f2a-5d6e7f8a9b0c');
    expect((await telemetry.logs()).map(({ body }) => body)).toEqual([
      'Error: Dangling reference: (an id)',
      'Lost (an id)',
    ]);
    expect(await telemetry.everything()).not.toContain('cmy0rchek');
    await telemetry.stop();
  });

  it("leaves out the value GraphQL couldn't send", async () => {
    silence();
    const telemetry = recordTelemetry();
    console.error(
      new GraphQLError('ID cannot represent value: { name: "Ada Secret" }')
    );
    expect((await telemetry.logs())[0]?.body).toBe(
      'GraphQLError: ID cannot represent value'
    );
    expect(await telemetry.everything()).not.toContain('Secret');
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

  it('posts each signal to its own path, squeezed, with the headers it was given', async () => {
    const asked: Record<string, string | undefined>[] = [];
    const grafana = createServer((req, res) => {
      asked.push({
        path: req.url,
        authorization: req.headers.authorization,
        encoding: req.headers['content-encoding'],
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
          encoding: 'gzip',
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
