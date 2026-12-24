import {
  addressed,
  CALL_ENDS,
  CALL_VERSION,
  LINE_CLOSED,
  opened,
  type CallSignal,
} from '@msgr/media';
import { gql } from '../../lib/__generated__';
import type { CallPorts } from '../../lib/call';
import { socketAddress } from './client';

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
        ...CallOn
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

/** Opens lines to a call: a socket whose text is signals, and whose bytes are packets, each after its seat's. */
export const linesTo =
  (callId: string): CallPorts['openLine'] =>
  (seat, events) => {
    const at = seat === null ? '' : `&seat=${seat}`;
    const socket = new WebSocket(
      socketAddress(`/calls/${callId}?version=${CALL_VERSION}${at}`)
    );
    socket.binaryType = 'arraybuffer';
    socket.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
      if (typeof data === 'string') {
        events.said(JSON.parse(data) as CallSignal);
        return;
      }
      if (data.byteLength > 0) events.packet(...opened(new Uint8Array(data)));
    };
    socket.onclose = ({ code, reason }) =>
      events.closed(
        code === LINE_CLOSED.over
          ? CALL_ENDS.find((end) => end === reason) ?? null
          : null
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
        if (open()) socket.send(addressed(to, packet));
      },
      close: () => letGo(LINE_CLOSED.done),
      drop: () => letGo(LINE_CLOSED.dropped),
    };
  };
