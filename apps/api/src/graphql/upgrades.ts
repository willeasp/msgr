import {
  STATUS_CODES,
  type IncomingMessage,
  type Server as HttpServer,
} from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { measureSockets, type SocketKind } from './telemetry.js';

/*
 * Sockets, before they are: each asks for its address over HTTP, and is
 * taken over by whatever serves WebSockets there. And one rule for them all
 * from then on: what a page hasn't read yet waits in this process, so one that
 * asks and never reads the answers gets no more of them.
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

/** A socket this far behind gets nothing it can do without until it has caught up. */
export const BEHIND = 8 * 1024;
/** And one this far behind isn't listening: it's let go. */
const DEAF = 256 * 1024;

/** Whether nobody reads what a socket is sent any more. It's then let go. */
export function isDeaf(
  socket: Pick<WebSocket, 'bufferedAmount' | 'terminate'>
): boolean {
  if (socket.bufferedAmount <= DEAF) return false;
  socket.terminate();
  return true;
}

/** Answers a socket's pings, and hears what it says, only while it reads what it's sent. */
export function mind(
  socket: Pick<WebSocket, 'bufferedAmount' | 'terminate' | 'on' | 'pong'>
): void {
  socket.on('message', () => void isDeaf(socket));
  socket.on('ping', (data) => {
    if (socket.bufferedAmount < BEHIND) socket.pong(data);
  });
}

/** Makes the sockets one of `serveUpgrades`' takers serves, counted, and each minded from its `connection`. */
export function socketServer(
  kind: SocketKind,
  maxPayload: number
): WebSocketServer {
  // Left to itself, the library answers every ping, read or not.
  const server = new WebSocketServer({
    noServer: true,
    autoPong: false,
    maxPayload,
  });
  measureSockets(kind, () => server.clients.size);
  return server.on('connection', mind);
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
