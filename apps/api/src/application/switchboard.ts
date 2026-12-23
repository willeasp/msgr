import {
  BEAT_MS,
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
  LINE_LOST_MS,
  SEATS,
  startCall,
  stopRinging,
  type Call,
  type Seat,
} from '../domain/call.js';
import type { Chat, ChatId } from '../domain/chat.js';
import type { InvalidInput } from '../domain/errors.js';
import { callBody } from '../domain/message.js';
import { ok, type Result } from '../domain/result.js';
import type { User, UserId } from '../domain/user.js';
import { createNotifier } from './notifier.js';
import type { Dependencies } from './ports.js';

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
  /** A packet whose first byte is the seat it's from. */
  pass(packet: Uint8Array): void;
  /** Closes it; null when it was lost, and may be opened again. */
  close(why: CallEnd | null): void;
}

/** What comes up a line, from whoever's it is. Once it's no longer theirs, nothing. */
export interface Place {
  /** To the page in `seat`, about the way between them. */
  tell(seat: Seat, said: unknown): void;
  /** A packet whose first byte is the seat it's for, which becomes the seat it's from. */
  pass(packet: Uint8Array): void;
  show(showing: Showing): void;
  /** Their answer to a beat. */
  beat(): void;
  /** They hung up. */
  hangUp(): void;
  /** The line closed without a word: they keep their place a while. */
  lost(): void;
}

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

interface Room {
  call: Call;
  chat: Chat;
  readonly people: Map<UserId, Person>;
  lastSeat: number;
  ringing: NodeJS.Timeout | null;
  readonly beating: NodeJS.Timeout;
}

export function createSwitchboard(
  ports: Omit<Dependencies, 'switchboard'>,
  newId: () => CallId = () => CallId(crypto.randomUUID())
) {
  const { repositories, events, callEvents, clock, stunUrl } = ports;
  const notifier = createNotifier(ports);
  const rooms = new Map<ChatId, Room>();

  /** Tells everyone on the line who's in the call now. */
  function tellAll({ call, people }: Room) {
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
  const announce = ({ chat }: Room) =>
    void callEvents
      .publish(chat)
      .catch((error) => console.error('Telling of a call failed', error));

  /** The call is now as given; `why` is told if that ends it. */
  function become(room: Room, call: Call, why: CallEnd = 'ended') {
    if (call === room.call) return;
    room.call = call;
    if (isOver(call)) return end(room, why);
    if (call.ringing.length === 0) quiet(room);
    tellAll(room);
    announce(room);
  }

  function quiet(room: Room) {
    if (room.ringing) clearTimeout(room.ringing);
    room.ringing = null;
  }

  /** Lets go of everything the call holds, closing every line. */
  function close(room: Room, why: CallEnd | null) {
    rooms.delete(room.chat.id);
    quiet(room);
    clearInterval(room.beating);
    for (const person of room.people.values()) letGo(person, why);
  }

  function end(room: Room, why: CallEnd) {
    close(room, why);
    announce(room);
    void leaveNote(room).catch((error) =>
      console.error('A call left no note', error)
    );
  }

  /**
   * Posts to the chat how long the call was, or that it was missed. Those
   * who know of it have read it; the rest are told if they missed it.
   */
  async function leaveNote({ call, chat }: Room) {
    const note = callNote(call, clock());
    if (!note) return;
    const message = await repositories.messages.append({
      ...callBody(note),
      chatId: chat.id,
      senderId: call.startedBy,
      createdAt: clock(),
    });
    if (!message) throw new Error('A note without an id of its own was taken');
    await Promise.all(
      call.known
        .filter((id) => id !== call.startedBy)
        .map((id) => repositories.reads.markRead(message, id, clock()))
    );
    await events.publish(message, chat.participantIds);
    if (note.seconds !== null) return;
    const [caller] = await repositories.users.findByIds([call.startedBy]);
    if (caller) void notifier.message(message, chat, caller, call.known);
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
  function wait(room: Room, person: Person) {
    letGo(person, null);
    person.leaving = setTimeout(() => go(room, person.userId), LINE_LOST_MS);
  }

  function go(room: Room, userId: UserId) {
    const person = room.people.get(userId);
    if (person) letGo(person, 'ended');
    room.people.delete(userId);
    become(room, leaveCall(room.call, userId));
  }

  function add(room: Room, userId: UserId): Person {
    const person: Person = {
      userId,
      seat: null,
      line: null,
      showing: { muted: true, camera: false },
      asked: 0,
      leaving: null,
    };
    room.people.set(userId, person);
    return person;
  }

  /** The next seat round that nobody has. */
  function freeSeat(room: Room): Seat {
    const taken = [...room.people.values()].map(({ seat }) => seat as number);
    do room.lastSeat = (room.lastSeat + 1) % SEATS;
    while (taken.includes(room.lastSeat));
    return room.lastSeat as Seat;
  }

  function beat(room: Room) {
    for (const person of room.people.values()) {
      if (!person.line) continue;
      if (person.asked >= LOST_BEATS) wait(room, person);
      else person.line.say({ type: 'beat' });
      person.asked++;
    }
  }

  return {
    /** The call on in the chat, if one is. */
    on: (chatId: ChatId): Call | null => rooms.get(chatId)?.call ?? null,

    find(id: string): Call | null {
      for (const { call } of rooms.values()) if (call.id === id) return call;
      return null;
    },

    /**
     * Starts a call in the chat and rings for whoever should answer; the
     * one already on, if there is one. Whoever started it has their place,
     * and as long to open their line as anyone who lost theirs.
     */
    start(chat: Chat, by: User): Result<Call, InvalidInput> {
      const on = rooms.get(chat.id);
      if (on) return ok(on.call);
      const call = startCall(chat, by.id, newId(), clock());
      if (!call.ok) return call;
      const room: Room = {
        call: call.value,
        chat,
        people: new Map(),
        lastSeat: -1,
        ringing: null,
        beating: setInterval(() => beat(room), BEAT_MS),
      };
      rooms.set(chat.id, room);
      wait(room, add(room, by.id));
      announce(room);
      if (call.value.rang) {
        room.ringing = setTimeout(
          () => become(room, stopRinging(room.call), 'unanswered'),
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
    ): Place | Extract<CallEnd, 'missing' | 'full'> {
      const room = rooms.get(chat.id);
      if (room?.call.id !== id) return 'missing';
      const joined = joinCall(room.call, userId, clock());
      if (!joined) return 'full';
      room.chat = chat;
      const person = room.people.get(userId) ?? add(room, userId);
      const back = seat !== null && seat === person.seat;
      letGo(person, back ? null : 'elsewhere');
      person.line = line;
      person.asked = 0;
      if (!back) {
        // Another page: it comes after everyone, to find its own ways to them.
        person.seat = freeSeat(room);
        room.people.delete(userId);
        room.people.set(userId, person);
      }
      const mine = person.seat as Seat;
      line.say({ type: 'welcome', seat: mine, stun: stunUrl });
      if (joined === room.call) tellAll(room);
      else become(room, joined);

      const lineTo = (seat: number) => {
        for (const other of room.people.values()) {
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
      return {
        tell: whileOpen((seat, said) =>
          lineTo(seat)?.say({ type: 'from', seat: mine, said })
        ),
        pass: whileOpen((packet) => {
          const to = lineTo(packet[0]);
          packet[0] = mine;
          to?.pass(packet);
        }),
        show: whileOpen((showing) => {
          person.showing = showing;
          tellAll(room);
        }),
        beat: whileOpen(() => {
          person.asked = 0;
        }),
        hangUp: whileOpen(() => go(room, userId)),
        lost: whileOpen(() => wait(room, person)),
      };
    },

    /**
     * They won't answer the chat's call, on any of their devices; or, in it
     * already, they've hung up with no line to say so by: before it opened,
     * or once it was lost.
     */
    decline(chatId: ChatId, userId: UserId): void {
      const room = rooms.get(chatId);
      if (!room) return;
      const person = room.people.get(userId);
      if (person && !person.line) go(room, userId);
      else become(room, declineCall(room.call, userId), 'declined');
    },

    /** The chat's people have changed: whoever left it leaves its call too. */
    follow(chat: Chat): void {
      const room = rooms.get(chat.id);
      if (!room) return;
      room.chat = chat;
      for (const id of room.call.people) {
        if (!chat.participantIds.includes(id)) go(room, id);
      }
    },

    /** The server is stopping: every line closes, and no call outlasts it. */
    stop(): void {
      for (const room of rooms.values()) close(room, null);
    },
  };
}
