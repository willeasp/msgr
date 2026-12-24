import {
  BEAT_MS,
  FRAME_LENGTH,
  LIGHT_SIDE,
  MAX_PACKET,
  NUMBERS,
  PACKET_MS,
  past,
  readVoice,
  VOICE_FRAMES,
  voiceAnalyser,
  voiceSynthesizer,
  writeLight,
  writeVoice,
  type Caller,
  type CallEnd,
  type CallSaid,
  type CallSignal,
  type Light,
  type Showing,
} from '@msgr/media';
import { createGate } from './call-gate';
import { createPace } from './call-pace';
import { createPeer, KEPT, type Brought, type Moment } from './call-peer';

/*
 * One page's end of a call (ADR 0020), whole but for the devices, which are
 * behind `CallPorts`: the tests run several against each other over a bad
 * network of their own.
 *
 * Eight times a second, at the pace the microphone gives samples, it makes
 * one moment of itself, what was said and how they look, and sends the same
 * to everyone: straight to them once a way has been found, and through the
 * server until then or whenever it's gone. Nothing is ever sent again.
 */

/** Our line to the server (data/call.ts). */
export interface Line {
  say(said: CallSaid): void;
  /** A packet, for the page in `seat`. */
  pass(seat: number, packet: Uint8Array): void;
  /** Closes it: we're leaving, and give up our place. */
  close(): void;
  /** Lets go of it, dead as it seems, to open another: our place is kept. */
  drop(): void;
}
export interface LineEvents {
  said(signal: CallSignal): void;
  /** A packet from the page in `seat`. */
  packet(seat: number, bytes: Uint8Array): void;
  /** It closed: for good, for a reason; or it was lost, null. */
  closed(why: CallEnd | null): void;
}

/** A way straight to another page (browser/call-way.ts). */
export interface Way {
  /** What the other page said of it. */
  hear(said: unknown): void;
  /** False while it isn't open. */
  send(packet: Uint8Array<ArrayBuffer>): boolean;
  /** Looks for a way anew, unless there's one: the network may have changed, or what was said of it been lost. */
  again(): void;
  close(): void;
}
export interface WayEvents {
  /** For the other page, to find each other by. */
  say(said: unknown): void;
  packet(bytes: Uint8Array): void;
}

export interface CallPorts {
  /** Opens a line to the call: on the seat we had, if we had one. */
  openLine(seat: number | null, events: LineEvents): Line;
  /** Looks for a way to another page: one of the two offers, the other answers. */
  openWay(offers: boolean, stun: string | null, events: WayEvents): Way;
  /** Plays a packet's samples of whoever is in `seat` when they're due (`createPlayout`). */
  play(seat: number, number: number, samples: Float32Array<ArrayBuffer>): void;
  /** Puts what the camera sees now in `light`; false when it's off or not ready. */
  look(light: Light): boolean;
  /** Milliseconds, only ever more. */
  now(): number;
  /** Does it once so many milliseconds have passed, unless it's called off. */
  after(ms: number, act: () => void): () => void;
}

/** Someone else in the call. */
export interface Person extends Caller {
  /** Whether anything of theirs has come lately: false while they join, or lose their network. */
  readonly here: boolean;
}

/** Why it's over for us. */
export type Over = CallEnd | 'left' | 'lost';

export interface CallState {
  /** Null while it's on. */
  readonly over: Over | null;
  /** Whether our line is open: not while we join, or our network is gone. */
  readonly connected: boolean;
  /** Everyone else in it, in the order they came. */
  readonly people: readonly Person[];
  /** Ids of whom it still rings for. */
  readonly ringing: readonly string[];
  /** When someone answered, by `now`; null while nobody has. */
  readonly since: number | null;
  readonly showing: Showing;
}

/** Whose picture it is: a seat's, or our own. */
export type Whose = number | 'mine';

/** What a call costs, in bytes a second each way. */
export interface Cost {
  readonly up: number;
  readonly down: number;
}

/** Without a beat for this long, our line is dead, whatever the browser says of it. */
const DEAF_MS = 2.5 * BEAT_MS;
/** We've lost the call when we've had no line for this long: the server has given our place up. */
const LOST_MS = 20_000;
/** How soon a lost line is opened again, the first time and then on. */
const REOPEN_MS = [0, 500, 1000, 2000, 3000];
/** Someone's talking until nothing of it has come for this long. */
const TALKING_MS = 2 * PACKET_MS + 60;
/** Someone nothing has come from for this long isn't here. */
const GONE_MS = 2500;
/** A way is good while something came by it this lately; until then, everything goes both ways. */
const PROVEN_MS = 1600;
/** With nobody new to see it, a picture coded alone comes at most this often, in moments. */
const ALONE = 6;
/** In a group, whoever only listens is seen moving half as often: that's fewer packets to everyone. */
const LISTENING = 2;
/** A picture nothing changed in is sent again this many moments later, so that the next can go on from it. */
const STALE = 20;
/** Past this share lost, pictures go on only from ones known to have come. */
const CAREFUL = 0.05;
/** Bytes a packet takes beside its own: IP, UDP, DTLS and SCTP straight there, or TCP, TLS and WebSocket. */
const AROUND = 93;
/** The largest picture that leaves room for a voice, twice, in its packet. */
const LARGEST = MAX_PACKET - 250;

/** A picture we sent, which the next may go on from. */
interface Sent {
  readonly number: number;
  readonly from: number | null;
  readonly light: Light;
}

interface Other {
  readonly caller: Caller;
  readonly peer: ReturnType<typeof createPeer>;
  readonly way: Way;
  readonly synthesize: ReturnType<typeof voiceSynthesizer>;
  /** When something last came straight from them. */
  direct: number;
  /** When a word of theirs last came, and whether that's still talking. */
  spoke: number;
  talking: boolean;
  here: boolean;
  light: Light | null;
}

/** What's new of someone: how they look, or whether they're talking. */
export type News = 'picture' | 'talking';

export type OnCall = ReturnType<typeof createCall>;

/** Joins a call. It goes on until `leave`, or the server says it's over. */
export function createCall(ports: CallPorts, showing: Showing) {
  let state: CallState = {
    over: null,
    connected: false,
    people: [],
    ringing: [],
    since: null,
    showing,
  };
  const listeners = new Set<() => void>();
  const watchers = new Set<(whose: Whose, news: News) => void>();

  let line: Line | null = null;
  let seat: number | null = null;
  let stun: string | null = null;
  let lostAt: number | null = ports.now();
  let beatAt = ports.now();
  let tries = 0;
  let reopening: (() => void) | null = null;
  const others = new Map<number, Other>();

  // Ourselves, moment by moment.
  let number = 0;
  const camera: Light = new Uint8Array(LIGHT_SIDE * LIGHT_SIDE);
  let sent: Sent[] = [];
  let sinceSent = 0;
  let sinceAlone = Infinity;
  let earlier: Uint8Array | null = null;
  let saying = false;
  const pace = createPace();
  const talking = createGate();
  const analyse = voiceAnalyser();
  const spent = meter(ports.now);

  function become(changed: Partial<CallState>) {
    state = { ...state, ...changed };
    for (const listener of listeners) listener();
  }
  const tell = (whose: Whose, news: News) => {
    for (const watcher of watchers) watcher(whose, news);
  };
  const people = () =>
    [...others.values()].map(({ caller, here }) => ({ ...caller, here }));

  // -------------------------------------------------------------------------
  // The line, and who's at the other ends

  function open() {
    reopening = null;
    beatAt = ports.now();
    const mine = ports.openLine(seat, {
      said: (signal) => {
        if (line === mine) hear(signal);
      },
      packet: (from, bytes) => {
        if (line === mine) take(from, bytes, false);
      },
      closed: (why) => {
        if (line !== mine) return;
        line = null;
        if (why) end(why);
        else reopen();
      },
    });
    line = mine;
  }

  /** The line is gone: opens another, sooner at first than later. */
  function reopen() {
    lostAt ??= ports.now();
    if (state.connected) become({ connected: false });
    if (ports.now() - lostAt > LOST_MS) return end('lost');
    const wait = REOPEN_MS[Math.min(tries++, REOPEN_MS.length - 1)];
    reopening = ports.after(wait, open);
  }

  /** Takes our hands off the line, before it says it closed. */
  function letGo(): Line | null {
    const mine = line;
    line = null;
    return mine;
  }

  function hear(signal: CallSignal) {
    beatAt = ports.now();
    switch (signal.type) {
      case 'welcome':
        // On another seat than we had, we're new to everyone again.
        if (seat !== signal.seat) meet([]);
        ({ seat, stun } = signal);
        lostAt = null;
        tries = 0;
        line?.say({ type: 'showing', ...state.showing });
        become({ connected: true });
        // What was said of a way while the line was down never arrived.
        for (const { way } of others.values()) way.again();
        break;
      case 'people':
        meet(signal.people);
        become({
          people: people(),
          ringing: signal.ringing,
          // The first says it best: the rest are only on their way longer.
          since:
            signal.seconds === null
              ? null
              : state.since ?? ports.now() - signal.seconds * 1000,
        });
        break;
      case 'from':
        others.get(signal.seat)?.way.hear(signal.said);
        break;
      case 'beat':
        line?.say({ type: 'beat' });
    }
  }

  /** Looks for a way to whoever is new, and lets go of whoever left. */
  function meet(callers: readonly Caller[]) {
    const seats = new Set(callers.map((caller) => caller.seat));
    for (const [at, other] of others) {
      if (seats.has(at)) continue;
      others.delete(at);
      other.way.close();
      tell(at, 'picture');
    }
    for (const caller of callers) {
      const at = caller.seat;
      const known = others.get(at);
      if (at === seat || seat === null) continue;
      if (known) {
        others.set(at, { ...known, caller });
        if (!caller.camera && known.light) see(at, null);
        continue;
      }
      others.set(at, stranger(caller, isAfter(seat, at, callers)));
    }
  }

  /** Someone new. Whoever came last offers: everyone there already is ready for it. */
  const stranger = (caller: Caller, offers: boolean): Other => ({
    caller,
    peer: createPeer(),
    way: ports.openWay(offers, stun, {
      say: (said) => line?.say({ type: 'to', seat: caller.seat, said }),
      packet: (bytes) => take(caller.seat, bytes, true),
    }),
    synthesize: voiceSynthesizer(),
    direct: -Infinity,
    spoke: -Infinity,
    talking: false,
    here: false,
    light: null,
  });

  function see(at: number, light: Light | null) {
    const other = others.get(at);
    if (!other) return;
    other.light = light;
    tell(at, 'picture');
  }

  /** A packet came from someone, straight or through the server. */
  function take(from: number, bytes: Uint8Array, straight: boolean) {
    const other = others.get(from);
    if (!other || state.over) return;
    spent.down(bytes.length + AROUND);
    if (straight) other.direct = ports.now();
    const brought: Brought | null = other.peer.receive(bytes, ports.now());
    if (!brought) return;
    if (!other.here) {
      other.here = true;
      become({ people: people() });
    }
    for (const { number: at, coded } of brought.voice) {
      ports.play(from, at, other.synthesize(readVoice(coded)));
    }
    if (brought.voice.length > 0) {
      other.spoke = ports.now();
      hearing(from, other, true);
    }
    if (brought.light && other.caller.camera) see(from, brought.light);
  }

  function hearing(at: number, other: Other, talking: boolean) {
    if (other.talking === talking) return;
    other.talking = talking;
    tell(at, 'talking');
  }

  // -------------------------------------------------------------------------
  // Ourselves

  /** Whether everyone has, or may have, what went under a picture's number, and all it goes on from. */
  function reaches(picture: Sent): boolean {
    for (const { peer, here } of others.values()) {
      // Whoever has lost their network says what they need when they're back.
      if (!here && peer.cameAt() > -Infinity) continue;
      for (let at: Sent | undefined = picture; ; ) {
        const got = peer.got(at.number);
        if (got) break;
        if (got === false || peer.lost() > CAREFUL) return false;
        if (at.from === null) break;
        const from: number = at.from;
        at = sent.find((it) => it.number === from);
        if (!at) return false;
      }
    }
    return true;
  }

  /** The picture to send this moment; null for none. */
  function picture(looking: boolean, talks: boolean): Moment['picture'] {
    sinceSent++;
    sinceAlone++;
    sent = sent.filter((it) => past(number, it.number) < KEPT);
    const coarseness = pace.next();
    if (!looking || coarseness === null) return null;
    if (others.size > 1 && !talks && sinceSent < LISTENING) return null;
    const before = sent.find(reaches) ?? null;
    if (!before && sinceAlone < ALONE) return null;
    const shot = writeLight(camera, before?.light ?? null, coarseness);
    const fits = shot.bytes.length <= LARGEST;
    if (!shot.changed && sinceSent < STALE) {
      pace.spent(0);
      return null;
    }
    // What's too large for a packet teaches the pace what the next should be.
    pace.spent(shot.bytes.length);
    if (!fits) return null;
    const from = before?.number ?? null;
    sent.unshift({ number, from, light: shot.light });
    sinceSent = 0;
    if (from === null) sinceAlone = 0;
    return { from, coded: shot.bytes };
  }

  /** One moment: what the microphone heard of it, or null while it's off. */
  function tick(samples: Float32Array | null) {
    if (state.over) return;
    const now = ports.now();
    if (line && now - beatAt > DEAF_MS) {
      letGo()?.drop();
      reopen();
    }
    if (lostAt !== null && now - lostAt > LOST_MS) return end('lost');

    number = (number + 1) % NUMBERS;
    let voice: Uint8Array | null = null;
    if (samples && !state.showing.muted) {
      const codes = analyse(samples);
      if (talking(samples)) voice = writeVoice(codes);
    }
    const looking = state.showing.camera && ports.look(camera);
    if (looking) tell('mine', 'picture');
    if (saying !== (voice !== null)) {
      saying = voice !== null;
      tell('mine', 'talking');
    }

    if (others.size > 0) {
      const moment: Moment = {
        number,
        voice,
        earlier,
        picture: picture(looking, voice !== null),
      };
      let late = 0;
      let lost = 0;
      let gone = false;
      for (const [at, other] of others) {
        send(at, other, moment, now);
        if (now - other.spoke > TALKING_MS) hearing(at, other, false);
        if (!other.here) continue;
        if (now - other.peer.cameAt() > GONE_MS) {
          other.here = false;
          gone = true;
          continue;
        }
        late = Math.max(late, other.peer.late());
        lost = Math.max(lost, other.peer.lost());
      }
      pace.feel(late, lost, others.size, now);
      if (gone) become({ people: people() });
    }
    earlier = voice;
  }

  function send(at: number, other: Other, moment: Moment, now: number) {
    const packet = other.peer.pack(moment, now);
    if (!packet) return;
    const straight = other.way.send(packet);
    if (straight) spent.up(packet.length + AROUND);
    if (straight && now - other.direct < PROVEN_MS) return;
    if (!line || !state.connected) return;
    line.pass(at, packet);
    spent.up(packet.length + AROUND);
  }

  function end(over: Over) {
    if (state.over) return;
    reopening?.();
    letGo()?.close();
    for (const { way } of others.values()) way.close();
    others.clear();
    become({ over, connected: false, people: [], ringing: [] });
  }

  function set(changed: Partial<Showing>) {
    const next = { ...state.showing, ...changed };
    if (!next.camera && state.showing.camera) {
      // What it sees when it's on again goes on from nothing they still show.
      sent = [];
      tell('mine', 'picture');
    }
    become({ showing: next });
    if (state.connected) line?.say({ type: 'showing', ...next });
  }

  open();

  return {
    state: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    /** Someone's picture now, or our own, unmade: null while there's none. */
    picture: (whose: Whose): Light | null =>
      whose === 'mine'
        ? state.showing.camera && !state.over
          ? camera
          : null
        : others.get(whose)?.light ?? null,
    /** Whether they're talking now, or we are. */
    talking: (whose: Whose): boolean =>
      whose === 'mine' ? saying : others.get(whose)?.talking ?? false,
    /** Hears of every new picture, of none once a camera is off, and of talking. */
    watch(watcher: (whose: Whose, news: News) => void) {
      watchers.add(watcher);
      return () => void watchers.delete(watcher);
    },

    tick,
    mute: (muted: boolean) => set({ muted }),
    film: (camera: boolean) => set({ camera }),
    /** The page is seen again, or the network is back: whatever was lost may be found. */
    wake() {
      if (state.over) return;
      if (reopening) {
        reopening();
        tries = 0;
        open();
      }
      for (const { way } of others.values()) way.again();
    },
    leave: () => end('left'),
    cost: spent.lately,
  };
}

/** Whether our page came after the one in `at`, as everyone is told the order. */
const isAfter = (seat: number, at: number, callers: readonly Caller[]) =>
  callers.findIndex((caller) => caller.seat === seat) >
  callers.findIndex((caller) => caller.seat === at);

/** Samples in a moment. */
export const TICK_SAMPLES = VOICE_FRAMES * FRAME_LENGTH;

/** Adds up what goes each way, over the last few seconds. */
function meter(now: () => number) {
  const OVER_MS = 3000;
  const slots = Math.ceil(OVER_MS / PACKET_MS) + 1;
  const up = new Float64Array(slots);
  const down = new Float64Array(slots);
  let last = Math.floor(now() / PACKET_MS);
  const slot = () => {
    const at = Math.floor(now() / PACKET_MS);
    for (let i = Math.max(last + 1, at - slots + 1); i <= at; i++) {
      up[i % slots] = 0;
      down[i % slots] = 0;
    }
    last = at;
    return at % slots;
  };
  const rate = (bytes: Float64Array) =>
    bytes.reduce((sum, it) => sum + it, 0) / ((slots * PACKET_MS) / 1000);
  return {
    up: (bytes: number) => void (up[slot()] += bytes),
    down: (bytes: number) => void (down[slot()] += bytes),
    lately(): Cost {
      slot();
      return { up: rate(up), down: rate(down) };
    },
  };
}
