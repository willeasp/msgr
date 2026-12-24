import {
  STATUS_CODES,
  type IncomingMessage,
  type Server as HttpServer,
} from 'node:http';
import type { Duplex } from 'node:stream';

/*
 * Sockets, before they are: each asks for its address over HTTP, and is
 * taken over by whatever serves WebSockets there.
 */

/** Takes an upgrade to a socket, if its address is one it serves. */
export type Upgrade = (
  request: IncomingMessage,
  socket: Duplex,
  head: Buffer
) => boolean;

/**
 * Answers an upgrade as HTTP would, with no socket, and lets go of it: whoever
 * asked may never close their end.
 */
export function refuse(stream: Duplex, status: number): void {
  stream.once('finish', () => stream.destroy());
  stream.end(
    `HTTP/1.1 ${status} ${STATUS_CODES[status]}\r\nConnection: close\r\n\r\n`
  );
}

/**
 * Sends every upgrade to whichever takes its address, once `ready`: all of
 * them need the database. The rest hear there's nothing there.
 */
export function serveUpgrades(
  server: HttpServer,
  ready: Promise<unknown>,
  takers: readonly Upgrade[]
): void {
  server.on('upgrade', (request, socket, head) => {
    // Until a WebSocket takes it over, nobody listens for its errors.
    const drop = () => socket.destroy();
    socket.on('error', drop);
    ready.then(() => {
      if (!takers.some((takes) => takes(request, socket, head))) {
        refuse(socket, 404);
      }
    }, drop);
  });
}
