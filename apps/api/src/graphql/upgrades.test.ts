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

describe('a socket that asks', () => {
  /** One with so much waiting to be read, and what it's been answered. */
  const asking = (bufferedAmount: number) => {
    const socket = Object.assign(new EventEmitter(), {
      bufferedAmount,
      pong: vi.fn(),
      terminate: vi.fn(),
    });
    mind(socket as unknown as WebSocket);
    socket.emit('ping', Buffer.from('there?'));
    const answered = socket.pong.mock.calls.map(([data]) => String(data));
    socket.emit('message', Buffer.from('hello'));
    return { answered, gone: socket.terminate.mock.calls.length > 0 };
  };

  it('is answered while it reads, not while it’s behind, and let go once it never does', () => {
    expect(asking(0)).toEqual({ answered: ['there?'], gone: false });
    expect(asking(20_000)).toEqual({ answered: [], gone: false });
    expect(asking(1_000_000)).toEqual({ answered: [], gone: true });
  });
});
