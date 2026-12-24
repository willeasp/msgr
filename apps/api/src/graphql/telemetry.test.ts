import { SpanStatusCode } from '@opentelemetry/api';
import { once } from 'node:events';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import type { Call } from '../domain/call.js';
import type { User } from '../domain/user.js';
import { callCounter } from '../infrastructure/call-counter.js';
import { traced, tracedRepositories } from '../infrastructure/traced.js';
import {
  APP_ORIGIN,
  codeFor,
  createTestApp,
  testConfig,
} from '../testing/harness.js';
import { Page } from '../testing/lines.js';
import { recordTelemetry } from '../testing/telemetry.js';
import { startServer, type Server } from './server.js';

describe('what the server measures', () => {
  // Before the server, which measures from the moment it starts.
  const telemetry = recordTelemetry();
  const app = createTestApp({ countCall: callCounter() });
  let server: Server;
  let ada: User;
  let cookie: string;
  /** Before a session is looked up: a database waking up, or one that's down. */
  let beforeSession = async () => undefined as void;

  const post = (body: unknown) =>
    fetch(server.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  const dataOf = async (response: Response) =>
    ((await response.json()) as { data: Record<string, unknown> }).data;
  const operations = () => telemetry.metric('msgr.operations');
  /** The last request to end, once it's the one named: that's a moment after its answer. */
  const lastRequest = (name: string) =>
    vi.waitFor(async () => {
      const spans = await telemetry.spans();
      const request = spans.filter((span) => !span.parentSpanContext).at(-1);
      expect(request?.name).toBe(name);
      return { request, spans };
    });

  beforeAll(async () => {
    ada = await app.fixtures.user({ name: 'Ada', email: 'ada@example.com' });
    cookie = `token=${await app.tokenFor(ada)}`;
    const { repositories } = app.deps;
    server = await startServer(
      {
        ...app.deps,
        mailer: traced('mail', app.deps.mailer),
        repositories: tracedRepositories({
          ...repositories,
          users: {
            ...repositories.users,
            findBySession: async (session) => {
              await beforeSession();
              return repositories.users.findBySession(session);
            },
          },
          chats: {
            ...repositories.chats,
            findChannels: async () => {
              throw new Error('Lost db.example:5432');
            },
          },
        }),
      },
      testConfig
    );
  });
  afterAll(async () => {
    await server.stop();
    await telemetry.stop();
  });

  it('names a request after what it asked for, with what it looked up inside it', async () => {
    const chat = await app.fixtures.groupChat('Surprise party', [ada]);
    const sent = await post({
      operationName: 'NamedByWhoeverSentIt',
      query: `mutation NamedByWhoeverSentIt($input: SendMessageInput!) {
        aliased: sendMessage(input: $input) { id }
      }`,
      variables: { input: { chatId: chat.id, content: 'It is at eight' } },
    });
    const { data } = (await sent.json()) as {
      data: { aliased: { id: string } };
    };

    const { request, spans } = await lastRequest('mutation sendMessage');
    expect(request?.attributes).toEqual({
      'http.request.method': 'POST',
      'http.route': '/graphql',
      'http.response.status_code': 200,
      outcome: 'ok',
    });
    // Its body was read by then, which mustn't lose whose it is.
    const lookups = spans.filter(
      ({ parentSpanContext }) =>
        parentSpanContext?.spanId === request?.spanContext().spanId
    );
    expect(lookups.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['db.users.findBySession', 'db.messages.append'])
    );
    expect(await operations()).toEqual([
      {
        attributes: { operation: 'mutation sendMessage', outcome: 'ok' },
        value: 1,
      },
    ]);

    const everything = await telemetry.everything();
    for (const secret of [
      'It is at eight',
      'Surprise party',
      'Ada',
      'ada@example.com',
      'NamedByWhoeverSentIt',
      'aliased',
      ada.id,
      chat.id,
      data.aliased.id,
      cookie,
    ]) {
      expect(everything).not.toContain(secret);
    }
  });

  it('tells apart what a client got wrong and what we did', async () => {
    const logged = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    await post({
      query:
        'mutation { signIn(input: { requestId: "hunter2", code: "hunter2" }) { user { id } } }',
    });
    await post({ query: '{ nothingLikeThis }' });
    // An argument GraphQL can't take: its error quotes all of it.
    await post({
      query: `mutation ($name: String = "x") {
        join(input: { inviteCode: "hunter2", name: $name, requestId: "hunter2", code: "hunter2" }) { user { id } }
      }`,
      variables: { name: null },
    });
    // Not JSON: the client's own doing, so nothing to log.
    expect((await post('{"code": hunter2')).status).toBe(400);
    expect(logged).not.toHaveBeenCalled();
    await post({ query: '{ channels { name } }' });
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();

    const { spans } = await lastRequest('query channels');
    const failed = (await operations())
      .map(({ attributes }) => attributes)
      .filter(({ outcome }) => outcome !== 'ok');
    expect(failed).toEqual(
      expect.arrayContaining([
        { operation: 'mutation signIn', outcome: 'BAD_USER_INPUT' },
        { operation: 'mutation join', outcome: 'BAD_USER_INPUT' },
        { operation: 'invalid', outcome: 'GRAPHQL_VALIDATION_FAILED' },
        { operation: 'POST /graphql', outcome: '400' },
        { operation: 'query channels', outcome: 'INTERNAL_SERVER_ERROR' },
      ])
    );
    // Red where it went wrong, and all the way up.
    const red = spans.filter(
      ({ status }) => status.code === SpanStatusCode.ERROR
    );
    expect(red.map(({ name }) => name)).toEqual([
      'db.chats.findChannels',
      'query channels',
    ]);
    expect(await telemetry.everything()).not.toContain('hunter2');
  });

  it('never says a code, whose it is or what it was asked for by', async () => {
    const asked = await post({
      query: 'mutation { sendCode(input: { email: "ada@example.com" }) }',
    });
    const requestId = String((await dataOf(asked))['sendCode']);
    const code = codeFor(requestId);
    const answered = await post({
      query:
        'mutation ($input: SignInInput!) { signIn(input: $input) { user { id } } }',
      variables: { input: { requestId, code } },
    });
    expect(await dataOf(answered)).toEqual({
      signIn: { user: { id: ada.id } },
    });

    // It's sent after the answer.
    await vi.waitFor(async () =>
      expect(await telemetry.metric('msgr.port.duration')).toContainEqual(
        expect.objectContaining({
          attributes: { port: 'mail', operation: 'send' },
        })
      )
    );
    const everything = await telemetry.everything();
    // By itself: some measured second holds any eight digits.
    expect(everything).not.toMatch(new RegExp(`\\b${code}\\b`));
    for (const secret of [requestId, 'ada@example.com', ada.id]) {
      expect(everything).not.toContain(secret);
    }
  });

  it('times an answer from when it was asked for, waking the database included', async () => {
    beforeSession = () => new Promise((done) => setTimeout(done, 60));
    await post({ query: '{ me { id } }' });
    beforeSession = async () => undefined as void;

    const me = (await telemetry.metric('msgr.operation.duration')).find(
      ({ attributes }) => attributes['operation'] === 'query me'
    );
    expect(me?.value).toBe(1);
    expect(me && 'sum' in me ? me.sum : 0).toBeGreaterThan(0.05);
  });

  it('counts what failed before it was read, as when the database is down', async () => {
    const logged = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    beforeSession = () => Promise.reject(new Error('Lost db.example:5432'));
    expect((await post({ query: '{ me { id } }' })).status).toBe(500);
    beforeSession = async () => undefined as void;
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();

    expect(await operations()).toContainEqual({
      attributes: { operation: 'unknown', outcome: 'INTERNAL_SERVER_ERROR' },
      value: 1,
    });
  });

  it('counts what was done for someone who left before they heard so, once', async () => {
    let wake = () => undefined as void;
    const leaving = new AbortController();
    const asked = new Promise<void>((resolve) => {
      beforeSession = () => {
        resolve();
        return new Promise((done) => (wake = done));
      };
    });
    const sent = fetch(server.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ query: '{ chats { id } }' }),
      signal: leaving.signal,
    });
    await asked;
    leaving.abort();
    await expect(sent).rejects.toThrow('aborted');
    const { request } = await lastRequest('POST /graphql');
    expect(request?.attributes['http.response.status_code']).toBe(499);
    beforeSession = async () => undefined as void;
    wake();

    const chats = { operation: 'query chats', outcome: 'ok' };
    await vi.waitFor(async () =>
      expect(await operations()).toContainEqual({ attributes: chats, value: 1 })
    );
    expect(
      (await operations()).map(({ attributes }) => attributes)
    ).not.toContainEqual({ operation: 'POST /graphql', outcome: '499' });
  });

  it('counts calls, how their lines closed and what it carried for them, never whose', async () => {
    const bob = await app.fixtures.user({ name: 'Bob' });
    const chat = await app.fixtures.groupChat('Surprise party', [ada, bob]);
    await app.services().calls.start(ada, chat.id);
    const { id } = app.services().calls.on(chat) as Call;
    const open = async (user: User, query?: string) =>
      new Page(
        server.url,
        id,
        {
          cookie: `token=${await app.tokenFor(user)}`,
          origin: APP_ORIGIN,
        },
        query
      );
    const outdated = await open(bob, 'version=0');
    await outdated.closed;
    const hers = await open(ada);
    await hers.signal('welcome');
    const his = await open(bob);
    const { seat } = await his.signal('welcome');
    hers.socket.send(Uint8Array.of(seat, 7, 7, 7));
    // Nobody has this seat, so it's carried nowhere.
    hers.socket.send(Uint8Array.of(9, 7, 7, 7));
    await his.packet();
    his.socket.terminate();
    await his.closed;
    hers.socket.close(1000);

    await vi.waitFor(async () =>
      expect(await telemetry.metric('msgr.call.lines')).toEqual([
        { attributes: { outcome: 'outdated' }, value: 1 },
        { attributes: { outcome: 'lost' }, value: 1 },
        { attributes: { outcome: 'left' }, value: 1 },
      ])
    );
    expect(await telemetry.metric('msgr.call.relayed')).toEqual([
      { attributes: {}, value: 3 },
    ]);
    // Bob keeps his place a while; the server stops first.
    app.deps.switchboard.stop();
    expect(await telemetry.metric('msgr.calls')).toEqual([
      { attributes: { outcome: 'interrupted' }, value: 1 },
    ]);
    const [time] = await telemetry.metric('msgr.call.time');
    expect(time).toMatchObject({ attributes: {} });
    expect(time?.value).toBeGreaterThan(0);
    const everything = await telemetry.everything();
    for (const secret of [id, chat.id, bob.id, 'Bob']) {
      expect(everything).not.toContain(secret);
    }
  });

  it('counts the apps open and the people in calls, never which', async () => {
    const chat = await app.fixtures.groupChat('Surprise party', [ada]);
    await app.services().calls.start(ada, chat.id);
    const { id } = app.services().calls.on(chat) as Call;
    const headers = { cookie, origin: APP_ORIGIN };
    const sockets = [
      new WebSocket(server.url.replace(/^http/, 'ws'), 'graphql-transport-ws', {
        headers,
      }),
      new Page(server.url, id, headers).socket,
    ];
    await Promise.all(sockets.map((socket) => once(socket, 'open')));

    expect(await telemetry.metric('msgr.sockets')).toEqual([
      { attributes: { kind: 'feed' }, value: 1 },
      { attributes: { kind: 'call' }, value: 1 },
    ]);
    expect(await telemetry.everything()).not.toContain(id);
    for (const socket of sockets) socket.close();
  });

  it("names an address by its route, never by what's in it", async () => {
    const site = server.url.replace(/\/graphql$/, '');
    await fetch(`${site}/media/3f0e1c2a/movie`, { headers: { cookie } });
    await fetch(`${site}/reset/a-secret-code`);
    await fetch(`${site}/healthz`);
    // Not a route, whatever JavaScript finds by that name.
    await fetch(`${site}/constructor`);

    const { request } = await lastRequest('GET /media/:messageId/:part');
    expect(request?.attributes['http.response.status_code']).toBe(404);
    expect(await operations()).toContainEqual({
      attributes: { operation: 'GET /media/:messageId/:part', outcome: '404' },
      value: 1,
    });
    const everything = await telemetry.everything();
    expect(everything).not.toContain('3f0e1c2a');
    expect(everything).not.toContain('a-secret-code');
    expect(everything).not.toContain('healthz');
    expect(everything).not.toContain('native code');
  });
});
