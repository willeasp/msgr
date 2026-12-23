import type { Brand } from './brand.js';
import type { Chat, ChatId } from './chat.js';
import { invalidInput, type InvalidInput } from './errors.js';
import { err, ok, type Result } from './result.js';
import type { UserId } from './user.js';

export type CallId = Brand<string, 'CallId'>;
export const CallId = (value: string): CallId => value as CallId;

/** The most people in one call: each sends their packets to every other. */
export const MAX_CALL_PEOPLE = 8;

/** How long a call rings before nobody's answering. */
export const RING_MS = 45_000;

/**
 * How long someone keeps their place in a call without a line to it: from
 * starting it until their line opens, and while a phone finds its network.
 */
export const LINE_LOST_MS = 15_000;

/**
 * A video call in a chat, while it lasts: a chat has at most one, for its
 * participants alone. In a direct or a group chat it rings for everyone
 * else; in a channel it only shows that it's on.
 */
export interface Call {
  readonly id: CallId;
  readonly chatId: ChatId;
  /** Between two, it's over as soon as either goes; any other, once everyone has (`isOver`). */
  readonly betweenTwo: boolean;
  /** Whether it rang for anyone: a channel's never does. */
  readonly rang: boolean;
  readonly startedBy: UserId;
  readonly startedAt: Date;
  /** When someone first joined whoever started it; null while nobody has. */
  readonly answeredAt: Date | null;
  /** Who is in it, in the order they came. */
  readonly people: readonly UserId[];
  /** Whom it still rings for. */
  readonly ringing: readonly UserId[];
  /** Everyone who has been in it or turned it down: they know of it. */
  readonly known: readonly UserId[];
}

/** Why a line to a call closed, as its person is told. */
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
  /** Their app is another version, whose packets nobody could read (`CALL_VERSION`). */
  | 'outdated';

/** A new call in the chat; there is nobody to call in someone's chat with themselves. */
export function startCall(
  chat: Chat,
  startedBy: UserId,
  id: CallId,
  now: Date
): Result<Call, InvalidInput> {
  if (chat.kind === 'self') {
    return err(invalidInput('chatId', 'There’s nobody to call here'));
  }
  const ringing =
    chat.kind === 'channel'
      ? []
      : chat.participantIds.filter((id) => id !== startedBy);
  return ok({
    id,
    chatId: chat.id,
    betweenTwo: chat.kind === 'direct',
    rang: ringing.length > 0,
    startedBy,
    startedAt: now,
    answeredAt: null,
    people: [startedBy],
    ringing,
    known: [startedBy],
  });
}

const without = (people: readonly UserId[], person: UserId) =>
  people.filter((id) => id !== person);
const having = (people: readonly UserId[], person: UserId) =>
  people.includes(person) ? people : [...people, person];

/** The call with `person` in it; null when it's full. Already in it, it's as it was. */
export function joinCall(call: Call, person: UserId, now: Date): Call | null {
  if (call.people.includes(person)) return call;
  if (call.people.length >= MAX_CALL_PEOPLE) return null;
  return {
    ...call,
    answeredAt: call.answeredAt ?? now,
    people: [...call.people, person],
    ringing: without(call.ringing, person),
    known: having(call.known, person),
  };
}

/** The call once `person` has gone from it. */
export const leaveCall = (call: Call, person: UserId): Call =>
  call.people.includes(person)
    ? { ...call, people: without(call.people, person) }
    : call;

/** The call once `person` won't answer. */
export const declineCall = (call: Call, person: UserId): Call =>
  call.ringing.includes(person)
    ? {
        ...call,
        ringing: without(call.ringing, person),
        known: having(call.known, person),
      }
    : call;

/** The call once it has rung long enough. */
export const stopRinging = (call: Call): Call => ({ ...call, ringing: [] });

/** Whether that was all: everyone has gone, or, between two, the other has or won't come. */
export const isOver = ({ betweenTwo, people, ringing }: Call): boolean =>
  people.length === 0 ||
  (betweenTwo && people.length < 2 && ringing.length === 0);

/** What a call leaves in its chat's history, posted as whoever started it. */
export interface CallNote {
  /** How long it lasted from when someone answered; null when nobody did. */
  readonly seconds: number | null;
}

/**
 * The note a call leaves when it's over: how long it was, or that it was
 * missed. One nobody was rung for and nobody joined leaves none.
 */
export function callNote(call: Call, now: Date): CallNote | null {
  if (!call.answeredAt) return call.rang ? { seconds: null } : null;
  const lasted = now.getTime() - call.answeredAt.getTime();
  return { seconds: Math.max(1, Math.round(lasted / 1000)) };
}

/** What a note says: "Missed call", "Call, 48 sec", "Call, 12 min" or "Call, 1 hr 5 min". */
export function noteWords({ seconds }: CallNote): string {
  if (seconds === null) return 'Missed call';
  if (seconds < 60) return `Call, ${seconds} sec`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `Call, ${minutes} min`;
  const left = minutes % 60;
  return `Call, ${Math.floor(minutes / 60)} hr${left ? ` ${left} min` : ''}`;
}

/**
 * Someone's page in a call. A page that loses its line and opens it again
 * keeps its seat, so whatever it has with the others goes on; the same
 * person on another page, or another device, takes a new one.
 */
export type Seat = Brand<number, 'Seat'>;
/** Seats go round again after this many: one byte says whose a packet is. */
export const SEATS = 256;
export const Seat = {
  parse(raw: unknown): Seat | null {
    return Number.isInteger(raw) && Number(raw) >= 0 && Number(raw) < SEATS
      ? (raw as Seat)
      : null;
  },
};

/** What someone's own end says of itself. */
export interface Showing {
  readonly muted: boolean;
  readonly camera: boolean;
}

/** Someone in a call, as everyone in it is told. */
export interface Caller extends Showing {
  readonly seat: Seat;
  readonly userId: UserId;
}

/** What the server says down a line, besides passing packets on. */
export type CallSignal =
  /** The first thing: which seat is theirs, and what helps them find a way straight to the others. */
  | {
      readonly type: 'welcome';
      readonly seat: Seat;
      readonly stun: string | null;
    }
  /** Who's in the call, in the order they came, and whom it rings for: at once, and whenever that changes. */
  | {
      readonly type: 'people';
      readonly people: readonly Caller[];
      readonly ringing: readonly UserId[];
      /** Seconds since someone answered; null while nobody has. */
      readonly seconds: number | null;
    }
  /** What another page has to say about the way between the two: only they know what it means. */
  | { readonly type: 'from'; readonly seat: Seat; readonly said: unknown }
  /** Said every so often, and answered with one: a line where it isn't is dead. */
  | { readonly type: 'beat' };

/** What comes up a line, besides packets. */
export type CallSaid =
  | { readonly type: 'to'; readonly seat: Seat; readonly said: unknown }
  | ({ readonly type: 'showing' } & Showing)
  | { readonly type: 'beat' };
export const CallSaid = {
  /** Null for anything else. */
  parse(raw: unknown): CallSaid | null {
    if (typeof raw !== 'object' || raw === null) return null;
    const { type, seat, said, muted, camera } = raw as Record<string, unknown>;
    switch (type) {
      case 'beat':
        return { type };
      case 'showing':
        return typeof muted === 'boolean' && typeof camera === 'boolean'
          ? { type, muted, camera }
          : null;
      case 'to': {
        const to = Seat.parse(seat);
        return to !== null && said !== undefined
          ? { type, seat: to, said }
          : null;
      }
      default:
        return null;
    }
  },
};
