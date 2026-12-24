import { EventEmitter, once } from 'node:events';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import { mind, refuse } from './upgrades.js';

it('lets a refused stream go once it’s answered, whether or not the other end does', async () => {
  // As Node's HTTP server takes them: each end closes its own side.
  const server = createServer({ allowHalfOpen: true }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const page = connect({ port, host: '127.0.0.1', allowHalfOpen: true });
  const [stream] = (await once(server, 'connection')) as [Socket];
  let answer = '';
  page.on('data', (data) => (answer += data));
  const answered = once(page, 'end');

  const gone = once(stream, 'close');
  refuse(stream, 404);
  await gone;
  await answered;
  expect(answer).toMatch(/^HTTP\/1\.1 404 Not Found\r\n/);

  page.destroy();
  server.close();
});

describe('a socket', () => {
  /** One with so much waiting to be read. */
  const minded = (bufferedAmount: number) => {
    const send = vi.fn();
    const socket = Object.assign(new EventEmitter(), {
      bufferedAmount,
      send,
      pong: vi.fn(),
      terminate: vi.fn(),
    });
    mind(socket as unknown as WebSocket);
    return {
      socket,
      send,
      isGone: () => socket.terminate.mock.calls.length > 0,
    };
  };
  /** What one is answered, and whether it's let go. */
  const asking = (bufferedAmount: number) => {
    const { socket, isGone } = minded(bufferedAmount);
    socket.emit('ping', Buffer.from('there?'));
    const answered = socket.pong.mock.calls.map(([data]) => String(data));
    socket.emit('message', Buffer.from('hello'));
    return { answered, gone: isGone() };
  };

  it('that asks is answered while it reads, not while it’s behind, and let go once it never does', () => {
    expect(asking(0)).toEqual({ answered: ['there?'], gone: false });
    expect(asking(20_000)).toEqual({ answered: [], gone: false });
    expect(asking(1_000_000)).toEqual({ answered: [], gone: true });
  });

  it('that only listens is let go too once it never reads, and nobody hears that it wasn’t told', () => {
    for (const [behind, gone] of [
      [20_000, false],
      [1_000_000, true],
    ] as const) {
      const { socket, send, isGone } = minded(behind);
      const sent = vi.fn();
      socket.send('news', sent);
      expect(isGone()).toBe(gone);
      // As `ws` answers for one that's closed.
      send.mock.calls[0]?.[1](new Error('WebSocket is not open'));
      expect(sent.mock.calls).toEqual([[]]);
    }
  });
});
