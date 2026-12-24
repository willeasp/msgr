import {
  BEAT_MS,
  LINE_LOST_MS,
  RING_MS,
  type CallEnd,
  type CallSignal,
  type Showing,
} from '@msgr/media';
import {
  CallId,
  callNote,
  declineCall,
  isOver,
  joinCall,
  leaveCall,
  outcomeOf,
  SEATS,
  startCall,
  stopRinging,
  type Call,
  type CallNote,
  type Seat,
} from '../domain/call.js';
import type { Chat, ChatId } from '../domain/chat.js';
import type { InvalidInput } from '../domain/errors.js';
import { callBody } from '../domain/message.js';
import { err, ok, type Result } from '../domain/result.js';
import type { User, UserId } from '../domain/user.js';
import { createNotifier } from './notifier.js';
import type { Ports } from './ports.js';

/*
 * The telephone exchange (ADR 0020): every call that's on, and an open line
 * to everyone in it. It tells each page who else is there and passes on what
 * two of them say to find a way straight to each other. Until they have one,
 * or if none can be had, it passes their packets on too, without looking
 * inside: a packet is made to be lost, so there's nothing to keep, count or
 * send again.
 *
 * It lives in this process, like the live feeds, so a restart ends every
 * call. The rules of a call are in domain/call.ts; here is what they need of
 * the world: lines, time, and telling people.
 */

/** Beats without an answer before a line is lost, whatever it says of itself. */
const LOST_BEATS = 2;

/** One page's line to a call, as the transport holds it open. */
export interface Line {
  say(signal: CallSignal): void;
  /** A packet from the page in `seat`. */
  pass(seat: Seat, packet: Uint8Array): void;
  /** Closes it; null when it was lost, and may be opened again. */
  close(why: CallEnd | null): void;
}

/** What comes up a line, from whoever's it is. Once it's no longer theirs, nothing. */
export interface Place {
  /** To the page in `seat`, about the way between them. */
  tell(seat: Seat, said: string): void;
  /** A packet for the page in `seat`. */
  pass(seat: Seat, packet: Uint8Array): void;
  show(showing: Showing): void;
  /** Their answer to a beat. */
  beat(): void;
  /** They hung up. */
  hangUp(): void;
  /** The line closed without a word: they keep their place a while. */
  lost(): void;
}

/** Someone's place in a call, or why there's none for them. */
export type Joined = Result<Place, Extract<CallEnd, 'missing' | 'full'>>;

export type Switchboard = ReturnType<typeof createSwitchboard>;

/** Someone in a call, and the page they're in it on. */
interface Person {
  readonly userId: UserId;
  /** Null until their first page opens a line. */
  seat: Seat | null;
  line: Line | null;
  showing: Showing;
  /** Beats asked for since the last answer. */
  asked: number;
  /** Gives their place up, while they have no line. */
  leaving: NodeJS.Timeout | null;
}

/** A call that's on, and what's open and running for it. */
interface LiveCall {
  call: Call;
  chat: Chat;
  readonly people: Map<UserId, Person>;
  lastSeat: number;
  ringing: NodeJS.Timeout | null;
  readonly beating: NodeJS.Timeout;
}

export function createSwitchboard(ports: Ports) {
  const { repositories, events, callEvents, countCall, clock, stunUrl } = ports;
  const notifier = createNotifier(ports);
  const calls = new Map<ChatId, LiveCall>();

  /** Tells everyone on the line who's in the call now. */
  function tellAll({ call, people }: LiveCall) {
    const signal: CallSignal = {
      type: 'people',
      people: [...people.values()].flatMap(({ seat, userId, showing }) =>
        seat === null ? [] : [{ seat, userId, ...showing }]
      ),
      ringing: call.ringing,
      seconds:
        call.answeredAt &&
        (clock().getTime() - call.answeredAt.getTime()) / 1000,
    };
    for (const { line } of people.values()) line?.say(signal);
  }

  /** Tells everyone in the chat that its call isn't as it was. */
  const announce = ({ chat }: LiveCall) =>
    void callEvents
      .publish(chat)
      .catch((error) => console.error('Telling of a call failed', error));

  /** The call is now as given; `why` is told if that ends it. */
  function become(live: LiveCall, call: Call, why: CallEnd = 'ended') {
    if (call === live.call) return;
    live.call = call;
    if (isOver(call)) return end(live, why);
    if (call.ringing.length === 0) quiet(live);
    tellAll(live);
    announce(live);
  }

  function quiet(live: LiveCall) {
    if (live.ringing) clearTimeout(live.ringing);
    live.ringing = null;
  }

  /**
   * Lets go of everything the call holds, closing every line, and counts it;
   * null when it's cut short. Answers with the note it leaves, if any.
   */
  function close(live: LiveCall, why: CallEnd | null): CallNote | null {
    calls.delete(live.chat.id);
    quiet(live);
    clearInterval(live.beating);
    for (const person of live.people.values()) letGo(person, why);
    const note = callNote(live.call, clock());
    countCall(why ? outcomeOf(note) : 'interrupted', note?.seconds ?? 0);
    return note;
  }

  function end(live: LiveCall, why: CallEnd) {
    const note = close(live, why);
    announce(live);
    if (!note) return;
    void leaveNote(live, note).catch((error) =>
      console.error('A call left no note', error)
    );
  }

  /**
   * Posts to the chat how long the call was, or that it was missed, and
   * tells whoever missed it.
   */
  async function leaveNote({ call, chat }: LiveCall, note: CallNote) {
    const message = await repositories.messages.append({
      ...callBody(note),
      chatId: chat.id,
      senderId: call.startedBy,
      createdAt: clock(),
    });
    if (!message) throw new Error('A note without an id of its own was taken');
    await events.publish(message, chat.participantIds);
    if (note.missedBy.length === 0) return;
    const [caller] = await repositories.users.findByIds([call.startedBy]);
    if (caller) void notifier.message(message, chat, caller);
  }

  /** They have a line again, or are gone: there's nothing to give up. */
  function stay(person: Person) {
    if (person.leaving) clearTimeout(person.leaving);
    person.leaving = null;
  }

  function letGo(person: Person, why: CallEnd | null) {
    stay(person);
    const { line } = person;
    // Forgotten first, so that its closing says nothing of its person.
    person.line = null;
    line?.close(why);
  }

  /** They keep their place without a line, but not for long. */
  function wait(live: LiveCall, person: Person) {
    letGo(person, null);
    person.leaving = setTimeout(() => go(live, person.userId), LINE_LOST_MS);
  }

  function go(live: LiveCall, userId: UserId) {
    const person = live.people.get(userId);
    if (person) letGo(person, 'ended');
    live.people.delete(userId);
    become(live, leaveCall(live.call, userId));
  }

  function add(live: LiveCall, userId: UserId): Person {
    const person: Person = {
      userId,
      seat: null,
      line: null,
      showing: { muted: true, camera: false },
      asked: 0,
      leaving: null,
    };
    live.people.set(userId, person);
    return person;
  }

  /** The next seat round that nobody has. */
  function freeSeat(live: LiveCall): Seat {
    const taken = [...live.people.values()].map(({ seat }) => seat as number);
    do live.lastSeat = (live.lastSeat + 1) % SEATS;
    while (taken.includes(live.lastSeat));
    return live.lastSeat as Seat;
  }

  function beat(live: LiveCall) {
    for (const person of live.people.values()) {
      if (!person.line) continue;
      if (person.asked >= LOST_BEATS) wait(live, person);
      else person.line.say({ type: 'beat' });
      person.asked++;
    }
  }

  return {
    /** The call on in the chat, if one is. */
    on: (chatId: ChatId): Call | null => calls.get(chatId)?.call ?? null,

    find(id: string): Call | null {
      for (const { call } of calls.values()) if (call.id === id) return call;
      return null;
    },

    /**
     * Starts a call in the chat and rings for whoever should answer; the
     * one already on, if there is one. Whoever started it has their place,
     * and as long to open their line as anyone who lost theirs.
     */
    start(chat: Chat, by: User): Result<Call, InvalidInput> {
      const on = calls.get(chat.id);
      if (on) return ok(on.call);
      const call = startCall(chat, by.id, CallId(crypto.randomUUID()));
      if (!call.ok) return call;
      const live: LiveCall = {
        call: call.value,
        chat,
        people: new Map(),
        lastSeat: -1,
        ringing: null,
        beating: setInterval(() => beat(live), BEAT_MS),
      };
      calls.set(chat.id, live);
      wait(live, add(live, by.id));
      announce(live);
      if (call.value.rang) {
        live.ringing = setTimeout(
          () => become(live, stopRinging(live.call), 'unanswered'),
          RING_MS
        );
        void notifier.calling(call.value, chat, by);
      }
      return call;
    },

    /**
     * Opens someone's line to a call, joining it if they weren't in it. Any
     * other line of theirs closes. `seat` is the one their page had when it
     * lost its last. The caller has seen that they're in the chat, which is
     * as it is now.
     */
    join(
      id: CallId,
      chat: Chat,
      userId: UserId,
      seat: Seat | null,
      line: Line
    ): Joined {
      const live = calls.get(chat.id);
      if (live?.call.id !== id) return err('missing');
      const joined = joinCall(live.call, userId, clock());
      if (!joined.ok) return joined;
      live.chat = chat;
      const person = live.people.get(userId) ?? add(live, userId);
      const back = seat !== null && seat === person.seat;
      letGo(person, back ? null : 'elsewhere');
      person.line = line;
      person.asked = 0;
      if (!back) {
        // Another page: it comes after everyone, to find its own ways to them.
        person.seat = freeSeat(live);
        live.people.delete(userId);
        live.people.set(userId, person);
      }
      const mine = person.seat as Seat;
      line.say({ type: 'welcome', seat: mine, stun: stunUrl });
      if (joined.value === live.call) tellAll(live);
      else become(live, joined.value);

      const lineTo = (seat: Seat) => {
        for (const other of live.people.values()) {
          if (other.seat === seat) return other.line;
        }
        return null;
      };
      /** Does it only while this line is still theirs. */
      const whileOpen =
        <T extends unknown[]>(act: (...args: T) => void) =>
        (...args: T) => {
          if (person.line === line) act(...args);
        };
      return ok({
        tell: whileOpen((seat, said) =>
          lineTo(seat)?.say({ type: 'from', seat: mine, said })
        ),
        pass: whileOpen((seat, packet) => lineTo(seat)?.pass(mine, packet)),
        show: whileOpen((showing) => {
          person.showing = showing;
          tellAll(live);
        }),
        beat: whileOpen(() => {
          person.asked = 0;
        }),
        hangUp: whileOpen(() => go(live, userId)),
        lost: whileOpen(() => wait(live, person)),
      });
    },

    /**
     * They won't answer the chat's call, on any of their devices; or, in it
     * already, they've hung up with no line to say so by: before it opened,
     * or once it was lost.
     */
    decline(chatId: ChatId, userId: UserId): void {
      const live = calls.get(chatId);
      if (!live) return;
      const person = live.people.get(userId);
      if (person && !person.line) go(live, userId);
      else become(live, declineCall(live.call, userId), 'declined');
    },

    /** The chat's people have changed: whoever left it leaves its call too. */
    follow(chat: Chat): void {
      const live = calls.get(chat.id);
      if (!live) return;
      live.chat = chat;
      for (const id of live.call.people) {
        if (!chat.participantIds.includes(id)) go(live, id);
      }
    },

    /** The server is stopping: every line closes, and no call outlasts it. */
    stop(): void {
      for (const live of calls.values()) close(live, null);
    },
  };
}
