/*
 * What the server and a page in a call say to each other down the page's
 * line, as JSON, beside the packets it passes on (packet.ts). Kept with them,
 * so both ends say the same (`CALL_VERSION`).
 */

/** Why a line to a call closed for good, as its person is told. */
export type CallEnd =
  /** The other person hung up, or everyone did. */
  | 'ended'
  /** Whoever was called said no. */
  | 'declined'
  /** It rang, and nobody answered. */
  | 'unanswered'
  /** They joined it again somewhere else, which took their place. */
  | 'elsewhere'
  /** No call of theirs has this id, or it's over. */
  | 'missing'
  /** As many people as fit are in it. */
  | 'full'
  /** Their app is another version, whose packets nobody could read. */
  | 'outdated';

/** Closes a line with a `CallEnd` as its reason; closed with any other code, it was lost, and may be opened again. */
export const LINE_OVER = 4000;

/** What someone's own end says of itself. */
export interface Showing {
  readonly muted: boolean;
  readonly camera: boolean;
}

/** Someone in a call, as everyone in it is told. */
export interface Caller extends Showing {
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
      readonly people: readonly Caller[];
      readonly ringing: readonly string[];
      /** Seconds since someone answered; null while nobody has. */
      readonly seconds: number | null;
    }
  /** What another page has to say about the way between the two: only they know what it means. */
  | { readonly type: 'from'; readonly seat: number; readonly said: unknown }
  /** Said every so often, and answered with one: a line where it isn't is dead. */
  | { readonly type: 'beat' };

/** How long a call rings before nobody's answering, in milliseconds. */
export const RING_MS = 45_000;

/** How often the server says `beat`, in milliseconds. */
export const BEAT_MS = 5000;

/** What a page says. */
export type CallSaid =
  | { readonly type: 'to'; readonly seat: number; readonly said: unknown }
  | ({ readonly type: 'showing' } & Showing)
  | { readonly type: 'beat' };
