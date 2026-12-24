import type { CallSaid as Said } from '@msgr/media';
import type { Brand } from './brand.js';
import type { Chat, ChatId } from './chat.js';
import { invalidInput, type InvalidInput } from './errors.js';
import { err, ok, type Result } from './result.js';
import type { UserId } from './user.js';

export type CallId = Brand<string, 'CallId'>;
export const CallId = (value: string): CallId => value as CallId;

/** The most people in one call: each sends their packets to every other. */
export const MAX_CALL_PEOPLE = 8;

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
  readonly startedBy: UserId;
  /** When someone first joined whoever started it; null while nobody has. */
  readonly answeredAt: Date | null;
  /** Who is in it, in the order they came. */
  readonly people: readonly UserId[];
  /** Whether it rings, or did: never, in a channel. */
  readonly rang: boolean;
  /** Whom it still rings for. */
  readonly ringing: readonly UserId[];
  /** Whom it has rung for in vain so far: they've neither joined it nor turned it down. */
  readonly missedBy: readonly UserId[];
}

/** A new call in the chat; there is nobody to call in someone's chat with themselves. */
export function startCall(
  chat: Chat,
  startedBy: UserId,
  id: CallId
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
    startedBy,
    answeredAt: null,
    people: [startedBy],
    rang: ringing.length > 0,
    ringing,
    missedBy: ringing,
  });
}

const without = (people: readonly UserId[], person: UserId) =>
  people.filter((id) => id !== person);

/** The call once `person` knows of it: it's no longer theirs to answer, or to miss. */
const knownTo = (call: Call, person: UserId): Call => ({
  ...call,
  ringing: without(call.ringing, person),
  missedBy: without(call.missedBy, person),
});

/** The call with `person` in it, unless it's full. Already in it, it's as it was. */
export function joinCall(
  call: Call,
  person: UserId,
  now: Date
): Result<Call, 'full'> {
  if (call.people.includes(person)) return ok(call);
  if (call.people.length >= MAX_CALL_PEOPLE) return err('full');
  return ok({
    ...knownTo(call, person),
    answeredAt: call.answeredAt ?? now,
    people: [...call.people, person],
  });
}

/** The call once `person` has gone from it. */
export const leaveCall = (call: Call, person: UserId): Call =>
  call.people.includes(person)
    ? { ...call, people: without(call.people, person) }
    : call;

/** The call once `person` won't answer. */
export const declineCall = (call: Call, person: UserId): Call =>
  call.ringing.includes(person) ? knownTo(call, person) : call;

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
  /** Whom it rang for in vain. To them its note is news; the rest know. */
  readonly missedBy: readonly UserId[];
}

/**
 * The note a call leaves when it's over: how long it was, or that it was
 * missed. One nobody was rung for and nobody joined leaves none.
 */
export function callNote(call: Call, now: Date): CallNote | null {
  const { answeredAt, rang, missedBy } = call;
  if (!answeredAt) return rang ? { seconds: null, missedBy } : null;
  const lasted = now.getTime() - answeredAt.getTime();
  return { seconds: Math.max(1, Math.round(lasted / 1000)), missedBy };
}

/**
 * How a call went: someone joined whoever started it, it rang in vain, it
 * didn't ring and nobody came, or the server stopped while it was on.
 */
export type CallOutcome = 'answered' | 'missed' | 'alone' | 'interrupted';

/** How a call that ended by itself went, by the note it left. */
export const outcomeOf = (note: CallNote | null): CallOutcome =>
  !note ? 'alone' : note.seconds === null ? 'missed' : 'answered';

/** What a note says: "Missed call", "Call, 48 sec", "Call, 12 min" or "Call, 1 hr 5 min". */
export function noteWords({ seconds }: Pick<CallNote, 'seconds'>): string {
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

/** What comes up a line, checked: a page of anyone's may say anything. */
export type CallSaid =
  | (Extract<Said, { type: 'to' }> & { readonly seat: Seat })
  | Exclude<Said, { type: 'to' }>;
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
        return to !== null && typeof said === 'string'
          ? { type, seat: to, said }
          : null;
      }
      default:
        return null;
    }
  },
};
