import { CALL_VERSION, MAX_PACKET, type CallSignal } from '@msgr/media';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import type { Call, Seat } from '../domain/call.js';
import type { Chat } from '../domain/chat.js';
import type { User } from '../domain/user.js';
import {
  createTestApp,
  expectOk,
  APP_ORIGIN,
  testConfig,
} from '../testing/harness.js';
import { ALLOWANCE, lineOver } from './calls.js';
import { startServer, type Server } from './server.js';

/** Someone's end of a line: what came down it, in order, as it comes. */
class Page {
  readonly socket: WebSocket;
  readonly closed: Promise<{ code: number; reason: string }>;
  #came: (CallSignal | Buffer)[] = [];
  #waiting: (() => void) | null = null;

  constructor(url: string, headers: Record<string, string>) {
    this.socket = new WebSocket(url, { headers });
    this.closed = new Promise((resolve) =>
      this.socket.once('close', (code, reason) =>
        resolve({ code, reason: reason.toString() })
      )
    );
    this.socket.on('error', () => undefined);
    this.socket.on('message', (data: Buffer, isBinary) => {
      this.#came.push(isBinary ? data : JSON.parse(data.toString()));
      this.#waiting?.();
    });
  }

  /** The next thing to come that `is` what's waited for; what came before it is gone. */
  async next<T extends CallSignal | Buffer>(
    is: (it: CallSignal | Buffer) => it is T
  ): Promise<T> {
    for (;;) {
      for (let it = this.#came.shift(); it; it = this.#came.shift()) {
        if (is(it)) return it;
      }
      await new Promise<void>((resolve) => (this.#waiting = resolve));
    }
  }

  signal = <T extends CallSignal['type']>(type: T) =>
    this.next(
      (it): it is Extract<CallSignal, { type: T }> =>
        !Buffer.isBuffer(it) && it.type === type
    );
  packet = async () => [...(await this.next((it) => Buffer.isBuffer(it)))];
  say = (said: unknown) => this.socket.send(JSON.stringify(said));
}

describe('a line to a call', () => {
  const app = createTestApp();
  let server: Server;
  let [ada, bob, cyd] = [] as unknown as [User, User, User];
  let chat: Chat;
  let call: Call;

  const open = async (
    user: User | null,
    {
      id = call.id as string,
      query = `version=${CALL_VERSION}`,
      headers = { origin: APP_ORIGIN } as Record<string, string>,
    } = {}
  ) => {
    const cookie: Record<string, string> = user
      ? { cookie: `token=${await app.tokenFor(user)}` }
      : {};
    const address = server.url.replace(/^http/, 'ws').replace(/graphql$/, '');
    return new Page(`${address}calls/${id}?${query}`, {
      ...headers,
      ...cookie,
    });
  };
  /** Both of the chat, in a new call. */
  const both = async () => {
    // The last test's is over once the server has heard its goodbyes.
    await vi.waitFor(() => expect(app.services().calls.on(chat)).toBeNull());
    await app.services().calls.start(ada, chat.id);
    call = app.services().calls.on(chat) as Call;
    const hers = await open(ada);
    const { seat: her } = await hers.signal('welcome');
    const his = await open(bob);
    const { seat: him } = await his.signal('welcome');
    return { hers, his, her, him };
  };

  beforeAll(async () => {
    [ada, bob, cyd] = (await Promise.all(
      ['Ada', 'Bob', 'Cyd'].map((name) => app.fixtures.user({ name }))
    )) as [User, User, User];
    chat = expectOk(await app.services().chats.openDirect(ada, bob.id));
    server = await startServer(app.deps, testConfig);
  });
  afterAll(() => server.stop());

  it('carries packets and words from one page to another, and ends with the call', async () => {
    const { hers, his, her, him } = await both();
    expect((await hers.signal('people')).people).toHaveLength(1);

    hers.socket.send(Uint8Array.of(him, 1, 2, 3));
    expect(await his.packet()).toEqual([her, 1, 2, 3]);
    his.say({ type: 'to', seat: her, said: '{"ice":1}' });
    expect(await hers.signal('from')).toMatchObject({
      seat: him,
      said: '{"ice":1}',
    });
    his.say({ type: 'showing', muted: false, camera: true });
    let people = await hers.signal('people');
    if (people.people[1]?.muted !== false) people = await hers.signal('people');
    expect(people.people[1]).toMatchObject({ userId: bob.id, camera: true });

    his.socket.close(1000);
    expect(await hers.closed).toEqual({ code: 4000, reason: 'ended' });
    expect(app.services().calls.on(chat)).toBeNull();
  });

  it('ignores what no page of ours would send', async () => {
    const { hers, his, her, him } = await both();
    hers.socket.send('not JSON');
    hers.say({ type: 'welcome' });
    hers.socket.send(new Uint8Array(0));
    hers.socket.send(Uint8Array.of(him, 1));
    hers.socket.send(new Uint8Array(MAX_PACKET + 2).fill(him));
    // Nested deeper than anything could be written out again.
    const deep = '['.repeat(7000) + ']'.repeat(7000);
    hers.socket.send(`{"type":"to","seat":${him},"said":${deep}}`);
    hers.socket.send(Uint8Array.of(him, 4, 2));
    expect(await his.packet()).toEqual([her, 4, 2]);

    hers.socket.send('x'.repeat(64 * 1024));
    expect((await hers.closed).code).toBe(1009);
    his.socket.close(1000);
  });

  it('carries no more than a call could need', async () => {
    const { hers, his, him } = await both();
    const packet = new Uint8Array(MAX_PACKET).fill(him);
    const sent = Math.ceil((8 * ALLOWANCE) / MAX_PACKET);
    let came = 0;
    his.socket.on('message', (_, isBinary) => {
      if (isBinary) came++;
    });
    for (let i = 0; i < sent; i++) hers.socket.send(packet);
    // Once the last word is through, so are all the packets there'll be.
    await new Promise((resolve) => {
      hers.socket.once('pong', resolve);
      hers.socket.ping();
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(came).toBeGreaterThan(0);
    expect(came).toBeLessThan(sent * 0.7);
    his.socket.close(1000);
    await hers.closed;
  });

  it('is only for whoever is in the chat, signed in, from the app itself', async () => {
    const { hers, his } = await both();
    const end = async (page: Promise<Page>) => (await page).closed;

    const missing = { code: 4000, reason: 'missing' };
    expect(await end(open(cyd))).toEqual(missing);
    expect(await end(open(ada, { id: crypto.randomUUID() }))).toEqual(missing);
    // Never a socket at all, so no reason either.
    const refused = { code: 1006, reason: '' };
    expect(await end(open(null))).toEqual(refused);
    expect(await end(open(ada, { id: 'nonsense' }))).toEqual(refused);
    const evil = { headers: { origin: 'https://evil.example' } };
    expect(await end(open(ada, evil))).toEqual(refused);

    his.socket.close(1000);
    await hers.closed;
  });

  it("tells a page whose packets the other couldn't read that it's outdated", async () => {
    const { hers, his } = await both();
    for (const query of ['', 'version=0']) {
      expect(await (await open(ada, { query })).closed).toEqual({
        code: 4000,
        reason: 'outdated',
      });
    }
    his.socket.close(1000);
    await hers.closed;
  });

  it('outlives a frame too long, or no frame at all, on a line it’s closing', async () => {
    for (const wrong of ['too long', 'nonsense']) {
      const page = await open(ada, { query: 'version=0' });
      page.socket.once('open', () => {
        if (wrong === 'too long') page.socket.send(Buffer.alloc(64 * 1024));
        // Beneath the socket: bytes no WebSocket would write.
        else {
          const { _socket: wire } = page.socket as unknown as {
            _socket: import('node:net').Socket;
          };
          wire.write(Buffer.alloc(64, 0xff));
        }
      });
      await page.closed;
    }
    // An error nobody heard would have failed the run, and ended the process.
    expect(app.services().calls.on(chat)).toBeNull();
  });

  it('loses only the line whose words it fails at, never the server', async () => {
    const { hers, his, her, him } = await both();
    await hers.signal('people');
    const logged = vi.spyOn(console, 'error').mockReturnValue();
    const send = vi.spyOn(WebSocket.prototype, 'send');
    hers.say({ type: 'to', seat: him, said: 'hello' });
    // Hers has gone; the next to be sent is the server's, to him.
    send.mockImplementationOnce(() => {
      throw new Error('a defect');
    });
    expect((await hers.closed).code).toBe(1006);
    expect(logged).toHaveBeenCalledOnce();
    vi.restoreAllMocks();

    const back = await open(ada, {
      query: `version=${CALL_VERSION}&seat=${her}`,
    });
    await back.signal('welcome');
    back.say({ type: 'to', seat: him, said: 'hello again' });
    expect((await his.signal('from')).said).toBe('hello again');
    his.socket.close(1000);
    await back.closed;
  });

  it('gives a page that lost its line its seat back', async () => {
    const { hers, his, him } = await both();
    his.socket.terminate();
    const back = await open(bob, {
      query: `version=${CALL_VERSION}&seat=${him}`,
    });
    expect((await back.signal('welcome')).seat).toBe(him);
    back.socket.close(1000);
    expect((await hers.closed).reason).toBe('ended');
  });

  it('takes someone out of the call whose session is ended', async () => {
    const { hers, his } = await both();
    app.deps.liveSessions.end(bob.id);
    expect((await his.closed).reason).toBe('ended');
    expect((await hers.closed).reason).toBe('ended');
  });
});

describe('a line that falls behind', () => {
  const behind = (bufferedAmount: number) => {
    const socket = {
      bufferedAmount,
      send: vi.fn(),
      close: vi.fn(),
      terminate: vi.fn(),
    };
    const line = lineOver(socket);
    line.pass(1 as Seat, Uint8Array.of(2, 3));
    line.say({ type: 'beat' });
    return {
      sent: socket.send.mock.calls.length,
      gone: socket.terminate.mock.calls.length > 0,
    };
  };

  it('misses packets, then nothing said, until it’s let go: no page piles up what it won’t read', () => {
    expect(behind(0)).toEqual({ sent: 2, gone: false });
    expect(behind(20_000)).toEqual({ sent: 1, gone: false });
    expect(behind(1_000_000)).toEqual({ sent: 0, gone: true });
  });
});
