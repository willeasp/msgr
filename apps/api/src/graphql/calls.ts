import {
  STATUS_CODES,
  type IncomingMessage,
  type Server as HttpServer,
} from 'node:http';
import type { Duplex } from 'node:stream';
import {
  CALL_VERSION,
  LINE_OVER,
  MAX_PACKET,
  type CallEnd,
  type CallSignal,
} from '@msgr/media';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import type { Dependencies } from '../application/ports.js';
import type { Line, Place } from '../application/switchboard.js';
import { CallSaid, Seat } from '../domain/call.js';
import type { User } from '../domain/user.js';
import { createContext, noCookie } from './context.js';

/*
 * A line to a call (ADR 0020): a WebSocket at /calls/:callId, behind the
 * session cookie like everything else. Text is what the switchboard and the
 * pages say to each other, as JSON; binary is packets on their way from one
 * page to another, a byte saying whose and then the packet as it came. They
 * wait for nothing: one that can't go at once is dropped, since the next
 * tells more than it did.
 */

/** How a browser closes a socket whose page is done with it, or gone. */
const DONE = [1000, 1001];

/** The most a line may be sent in one piece: how a browser can be reached takes a few KB. */
const MAX_SAID = 16 * 1024;
/**
 * What one line may send in bytes a second, and at once: far more than the
 * app does with the most people in a call, and little enough that no one
 * can make the server carry much.
 */
export const ALLOWANCE = 48 * 1024;
const AT_ONCE = 4 * ALLOWANCE;
/** What a packet counts for beside its bytes, so that empty ones aren't free. */
const EACH_PACKET = 64;
/** And what's said: rare, and some of it is told on to everyone in the call. */
const EACH_SAID = 512;
/** A line this far behind gets no more packets until it has caught up. */
const BEHIND = 8 * 1024;
/** And one this far behind, on words alone, isn't listening: it's let go. */
const DEAF = 256 * 1024;

const ADDRESS = /^\/calls\/([0-9a-f-]{36})$/;

/** Takes an upgrade to a socket, if its address is one it serves. */
export type Upgrade = (
  request: IncomingMessage,
  socket: Duplex,
  head: Buffer
) => boolean;

/**
 * Takes calls' upgrades: from whoever the request's session token says, and
 * never for another site's page (`isOurs`), which would ride its visitor's.
 */
export function serveCalls(
  deps: Dependencies,
  tokenOf: (request: IncomingMessage) => string | undefined,
  isOurs: (request: IncomingMessage) => boolean
): Upgrade {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_SAID });

  async function admit(
    request: IncomingMessage,
    stream: Duplex,
    head: Buffer
  ): Promise<void> {
    if (!isOurs(request)) return refuse(stream, 403);
    const ctx = await createContext(deps, {
      token: tokenOf(request),
      cookie: noCookie,
      cache: true,
    });
    const { viewer } = ctx;
    if (!viewer) return refuse(stream, 401);
    const url = new URL(request.url ?? '', 'http://localhost');
    const [, callId] = ADDRESS.exec(url.pathname) ?? [];
    const seat = url.searchParams.get('seat');
    sockets.handleUpgrade(request, stream, head, (socket) => {
      // First of all, and even for one about to be closed: an error nobody
      // listens for, such as a frame too long, ends the whole process.
      socket.on('error', () => socket.terminate());
      const line = lineOver(socket);
      if (url.searchParams.get('version') !== String(CALL_VERSION)) {
        return line.close('outdated');
      }
      hear(
        socket,
        viewer,
        ctx.services.calls.join(
          viewer,
          callId,
          seat ? Seat.parse(Number(seat)) : null,
          line
        ),
        line
      );
    });
  }

  /** Passes what comes up the socket to its place in the call, once it has one. */
  function hear(
    socket: WebSocket,
    viewer: User,
    joining: Promise<Place | CallEnd>,
    line: Line
  ) {
    let place: Place | null = null;
    let closed: ((place: Place) => void) | null = null;
    const allowed = allowance();
    const forget = deps.liveSessions.hold(viewer.id, () => {
      if (place) place.hangUp();
      else line.close('missing');
    });
    socket.on('message', (data: RawData, isBinary) => {
      const bytes = data as Buffer;
      const cost = bytes.length + (isBinary ? EACH_PACKET : EACH_SAID);
      if (!place || !allowed(cost)) return;
      if (isBinary) {
        if (bytes.length > 2 && bytes.length <= MAX_PACKET + 1) {
          place.pass(bytes);
        }
        return;
      }
      const said = saidIn(bytes);
      if (said?.type === 'to') place.tell(said.seat, said.said);
      else if (said?.type === 'showing') place.show(said);
      else if (said) place.beat();
    });
    socket.on('close', (code) => {
      forget();
      closed = (its) => (DONE.includes(code) ? its.hangUp() : its.lost());
      if (place) closed(place);
    });
    joining.then(
      (joined) => {
        if (typeof joined === 'string') line.close(joined);
        else {
          place = joined;
          closed?.(place);
        }
      },
      (error) => {
        console.error('Joining a call failed', error);
        line.close(null);
      }
    );
  }

  return (request, socket, head) => {
    const [path] = (request.url ?? '').split('?');
    if (!ADDRESS.test(path)) return false;
    admit(request, socket, head).catch((error) => {
      console.error('Opening a line failed', error);
      socket.destroy();
    });
    return true;
  };
}

export const lineOver = (
  socket: Pick<WebSocket, 'bufferedAmount' | 'send' | 'close' | 'terminate'>
): Line => ({
  say(signal: CallSignal) {
    if (socket.bufferedAmount > DEAF) socket.terminate();
    else socket.send(JSON.stringify(signal));
  },
  pass(packet) {
    if (socket.bufferedAmount < BEHIND) socket.send(packet);
  },
  close(why) {
    if (why) socket.close(LINE_OVER, why);
    // Whoever lost it may not hear a goodbye; whoever can comes back.
    else socket.close(1012);
  },
});

function saidIn(bytes: Buffer): CallSaid | null {
  try {
    return CallSaid.parse(JSON.parse(bytes.toString()));
  } catch {
    return null;
  }
}

/** Whether what costs so many bytes may come now: a bucket that fills at `ALLOWANCE`. */
function allowance() {
  let left = AT_ONCE;
  let at = performance.now();
  return (cost: number) => {
    const now = performance.now();
    left = Math.min(AT_ONCE, left + ((now - at) / 1000) * ALLOWANCE);
    at = now;
    if (left < cost) return false;
    left -= cost;
    return true;
  };
}

/** Answers an upgrade as HTTP would, with no socket. */
function refuse(stream: Duplex, status: number): void {
  stream.end(
    `HTTP/1.1 ${status} ${STATUS_CODES[status]}\r\nConnection: close\r\n\r\n`
  );
}

/** Sends every upgrade to whichever takes its address; the rest hear there's nothing there. */
export function serveUpgrades(server: HttpServer, takers: readonly Upgrade[]) {
  server.on('upgrade', (request, socket, head) => {
    // Until a WebSocket takes it over, nobody listens for its errors.
    const lost = () => socket.destroy();
    socket.on('error', lost);
    if (takers.some((takes) => takes(request, socket, head))) return;
    refuse(socket, 404);
  });
}
