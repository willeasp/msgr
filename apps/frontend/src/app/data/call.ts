import {
  CALL_VERSION,
  LINE_OVER,
  type CallEnd,
  type CallSignal,
} from '@msgr/media';
import { gql } from '../../lib/__generated__';
import type { CallPorts } from '../../lib/call';

/*
 * Calls, as the server has them (ADR 0020): starting one, saying no to one,
 * and the line each page in one keeps open to it.
 */

/** Calls everyone in the chat, or finds the call that's on there; joined by a line either way. */
export const START_CALL = gql(`
  mutation StartCall($chatId: ID!) {
    startCall(chatId: $chatId) {
      id
      call {
        id
        ringing
        startedBy {
          id
          name
        }
        people {
          id
        }
      }
    }
  }
`);

/** The viewer won't answer: it stops ringing for them, everywhere. */
export const DECLINE_CALL = gql(`
  mutation DeclineCall($callId: ID!) {
    declineCall(callId: $callId)
  }
`);

/** Everything the server closes a line for good with. */
const ENDS: ReadonlySet<string> = new Set<CallEnd>([
  'ended',
  'declined',
  'unanswered',
  'elsewhere',
  'missing',
  'full',
  'outdated',
]);

/** Closes a line that has gone quiet: any code but 1000 or 1001, and the server keeps our place. */
const DROPPED = 4001;

/** Opens lines to a call: a socket whose text is signals, and whose bytes are packets, each after its seat's. */
export const linesTo =
  (callId: string): CallPorts['openLine'] =>
  (seat, events) => {
    const { protocol, host } = window.location;
    const at = seat === null ? '' : `&seat=${seat}`;
    const socket = new WebSocket(
      `${
        protocol === 'https:' ? 'wss' : 'ws'
      }://${host}/calls/${callId}?version=${CALL_VERSION}${at}`
    );
    socket.binaryType = 'arraybuffer';
    socket.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
      if (typeof data === 'string') {
        events.said(JSON.parse(data) as CallSignal);
        return;
      }
      const bytes = new Uint8Array(data);
      const [from] = bytes;
      if (from !== undefined) events.packet(from, bytes.subarray(1));
    };
    socket.onclose = ({ code, reason }) =>
      events.closed(
        code === LINE_OVER && ENDS.has(reason) ? (reason as CallEnd) : null
      );
    const open = () => socket.readyState === WebSocket.OPEN;
    const letGo = (code: number) => {
      socket.onclose = null;
      socket.onmessage = null;
      socket.close(code);
    };
    return {
      say(said) {
        if (open()) socket.send(JSON.stringify(said));
      },
      pass(to, packet) {
        if (!open()) return;
        const bytes = new Uint8Array(packet.length + 1);
        bytes[0] = to;
        bytes.set(packet, 1);
        socket.send(bytes);
      },
      // On purpose, which 1000 says: the server doesn't keep our place.
      close: () => letGo(1000),
      drop: () => letGo(DROPPED),
    };
  };
