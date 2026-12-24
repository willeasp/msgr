/*
 * What the server and a page in a call say to each other down the page's
 * line, as JSON, beside the packets it passes on (packet.ts). Kept with them,
 * so both ends say the same (`CALL_VERSION`).
 */

/** Why a line to a call closes for good, as its person is told. */
export const CALL_ENDS = [
  /** The other person hung up, or everyone did. */
  'ended',
  /** Whoever was called said no. */
  'declined',
  /** It rang, and nobody answered. */
  'unanswered',
  /** They joined it again somewhere else, which took their place. */
  'elsewhere',
  /** No call of theirs has this id, or it's over. */
  'missing',
  /** As many people as fit are in it. */
  'full',
  /** Their app is another version, whose packets nobody could read. */
  'outdated',
] as const;
export type CallEnd = (typeof CALL_ENDS)[number];

/** What a line is closed with, as a socket's code says it. With `dropped`, or a code that isn't here, it was lost, and may be opened again. */
export const LINE_CLOSED = {
  /** By a page whose person has hung up. */
  done: 1000,
  /** By a browser whose page has gone, and its person with it. */
  gone: 1001,
  /** By the server, for good: the reason is a `CallEnd`. */
  over: 4000,
  /** By a page that hears nothing down it, and will open another. */
  dropped: 4001,
};

/**
 * How long someone keeps their place in a call without a line to it, in
 * milliseconds: from starting it until their line opens, and while a phone
 * finds its network.
 */
export const LINE_LOST_MS = 15_000;

/** What someone's own end says of itself. */
export interface Showing {
  readonly muted: boolean;
  readonly camera: boolean;
}

/** Someone in a call, as everyone in it is told. */
export interface Seated extends Showing {
  /** Their page's: one byte, by which packets find it. */
  readonly seat: number;
  readonly userId: string;
}

/** What the server says. */
export type CallSignal =
  /** The first thing: which seat is theirs, and what helps them find a way straight to the others. */
  | {
      readonly type: 'welcome';
      readonly seat: number;
      readonly stun: string | null;
    }
  /** Who's in the call, in the order they came, and whom it rings for: at once, and whenever that changes. */
  | {
      readonly type: 'people';
      readonly people: readonly Seated[];
      readonly ringing: readonly string[];
      /** Seconds since someone answered; null while nobody has. */
      readonly seconds: number | null;
    }
  /** What another page has to say about the way between the two. */
  | { readonly type: 'from'; readonly seat: number; readonly said: string }
  /** Said every so often, and answered with one: a line where it isn't is dead. */
  | { readonly type: 'beat' };

/** How long a call rings before nobody's answering, in milliseconds. */
export const RING_MS = 45_000;

/** How often the server says `beat`, in milliseconds. */
export const BEAT_MS = 5000;

/** What a page says. */
export type CallSaid =
  /** To another, about the way between the two: text of their own, which the server passes on unread. */
  | { readonly type: 'to'; readonly seat: number; readonly said: string }
  | ({ readonly type: 'showing' } & Showing)
  | { readonly type: 'beat' };

/** A packet as it goes on a line: after its seat, whose it is or whom it's for. */
export function addressed(
  seat: number,
  packet: Uint8Array
): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(packet.length + 1);
  bytes[0] = seat;
  bytes.set(packet, 1);
  return bytes;
}
/** The seat, and the packet. */
export const opened = (bytes: Uint8Array): [number, Uint8Array] => [
  bytes[0],
  bytes.subarray(1),
];
