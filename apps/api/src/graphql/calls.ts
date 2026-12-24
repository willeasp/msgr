import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import {
  addressed,
  CALL_VERSION,
  LINE_CLOSED,
  MAX_PACKET,
  opened,
  type CallEnd,
  type CallSignal,
} from '@msgr/media';
import type { RawData, WebSocket } from 'ws';
import type { Dependencies } from '../application/ports.js';
import type { Joined, Line, Place } from '../application/switchboard.js';
import { CallSaid, Seat } from '../domain/call.js';
import type { User } from '../domain/user.js';
import { createContext, noCookie } from './context.js';
import { measureLines } from './telemetry.js';
import { BEHIND, refuse, socketServer, type Upgrade } from './upgrades.js';

/*
 * A line to a call (ADR 0020): a WebSocket at /calls/:callId, behind the
 * session cookie like everything else. Text is what the switchboard and the
 * pages say to each other, as JSON; binary is packets on their way from one
 * page to another, each after a seat's byte. They wait for nothing: one that
 * can't go at once is dropped, since the next tells more than it did.
 */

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

const ADDRESS = /^\/calls\/([0-9a-f-]{36})$/;

/**
 * Takes calls' upgrades: from whoever the request's session token says, and
 * never for another site's page (`isOurs`), which would ride its visitor's.
 */
export function serveCalls(
  deps: Dependencies,
  tokenOf: (request: IncomingMessage) => string | undefined,
  isOurs: (request: IncomingMessage) => boolean
): Upgrade {
  const sockets = socketServer('call', MAX_SAID);
  const measured = measureLines();

  /** A line over the socket, measured, and counted once it closes: by what we said, or else as its page did. */
  function measuredLine(socket: WebSocket): Line {
    const line = lineOver(socket, measured.passed);
    let said: CallEnd | null = null;
    socket.once('close', (code) =>
      measured.closed(said ?? (hungUp(code) ? 'left' : 'lost'))
    );
    return {
      ...line,
      close(why) {
        said ??= why;
        line.close(why);
      },
    };
  }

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
      sockets.emit('connection', socket, request);
      const line = measuredLine(socket);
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
    joining: Promise<Joined>,
    line: Line
  ) {
    let place: Place | null = null;
    let closed: ((place: Place) => void) | null = null;
    const allowed = allowance();
    const forget = deps.liveSessions.hold(viewer.id, () => {
      if (place) place.hangUp();
      else line.close('missing');
    });
    const heard = (bytes: Buffer, isBinary: boolean) => {
      const cost = bytes.length + (isBinary ? EACH_PACKET : EACH_SAID);
      if (!place || !allowed(cost)) return;
      if (isBinary) {
        const [seat, packet] = opened(bytes);
        const to = Seat.parse(seat);
        if (to !== null && packet.length > 1 && packet.length <= MAX_PACKET) {
          place.pass(to, packet);
        }
        return;
      }
      const said = saidIn(bytes);
      if (said?.type === 'to') place.tell(said.seat, said.said);
      else if (said?.type === 'showing') place.show(said);
      else if (said) place.beat();
    };
    socket.on('message', (data: RawData, isBinary) => {
      // A defect here is this line's alone: thrown on, it would end the
      // process, and with it every other call and feed.
      try {
        heard(data as Buffer, isBinary);
      } catch (error) {
        console.error('A line failed', error);
        socket.terminate();
      }
    });
    socket.on('close', (code) => {
      forget();
      closed = (its) => (hungUp(code) ? its.hangUp() : its.lost());
      if (place) closed(place);
    });
    joining.then(
      (joined) => {
        if (!joined.ok) return line.close(joined.error);
        place = joined.value;
        closed?.(place);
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

/** A line over the socket; `passed` hears the size of each packet that isn't dropped. */
export const lineOver = (
  socket: Pick<WebSocket, 'bufferedAmount' | 'send' | 'close'>,
  passed: (bytes: number) => void
): Line => ({
  say(signal: CallSignal) {
    socket.send(JSON.stringify(signal));
  },
  pass(seat, packet) {
    if (socket.bufferedAmount >= BEHIND) return;
    socket.send(addressed(seat, packet));
    passed(packet.length);
  },
  close(why) {
    if (why) socket.close(LINE_CLOSED.over, why);
    // Whoever lost it may not hear a goodbye; whoever can comes back.
    else socket.close(1012);
  },
});

/** Whether a page closed its line with this because its person has gone. */
const hungUp = (code: number) =>
  code === LINE_CLOSED.done || code === LINE_CLOSED.gone;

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
