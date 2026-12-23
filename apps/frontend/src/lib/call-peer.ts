import {
  HEARD_OF,
  MAX_PACKET,
  NUMBERS,
  packed,
  past,
  readLight,
  unpacked,
  type Heard,
  type Light,
  type Packet,
} from '@msgr/media';

/*
 * One other person's end of a call: what's been heard of theirs, and what
 * they've heard of ours. Each packet says which came, so both ends know
 * which pictures the other can go on from, how many get lost and how long
 * they take, without a packet more.
 */

/** Pictures this many numbers behind the newest are never gone on from. */
export const KEPT = 32;

/** After so long without a word, numbers may have gone round: what came before says nothing. */
const LONG_GONE = 12_000;

/** A word that all is well goes this often when there's nothing else to say, in moments. */
const QUIET = 8;
/**
 * How soon they're told what came, in moments: a picture soon, since the next
 * may go on from it; a word in time to say it again if words get lost. That
 * they were told isn't told, or it would never end.
 */
const TELL_PICTURE = 2;
const TELL_VOICE = 6;
/** Past this share lost, what was said last is said again. */
const REPEAT = 0.02;

/** Forgets what's of numbers too far behind `newest` to matter, before they come round again. */
function forgetOld(
  numbers: Set<number> | Map<number, unknown>,
  newest: number
) {
  for (const number of numbers.keys()) {
    if (past(newest, number) > KEPT) numbers.delete(number);
  }
}

/** What became of a packet sent to them. */
type Fate = 'on its way' | 'came' | 'lost';

/** What a packet of theirs brought. */
export interface Brought {
  /** What they said, under the number of the moment they said it. */
  readonly voice: readonly {
    readonly number: number;
    readonly coded: Uint8Array;
  }[];
  /** How they look now; null when it says nothing new of that. */
  readonly light: Light | null;
}

/** What goes to everyone at a moment. */
export type Moment = Omit<Packet, 'heard'>;

export type Peer = ReturnType<typeof createPeer>;

export function createPeer() {
  // Theirs, by number.
  let cameAt = -Infinity;
  const come = new Set<number>();
  let heard: Heard | null = null;
  /** Moments until they're to be told. */
  let telling = Infinity;
  const lights = new Map<number, Light>();
  let shown = -1;
  const voices = new Set<number>();
  // Ours, by number.
  const fates = new Array<Fate | undefined>(NUMBERS);
  const sentAt = new Float64Array(NUMBERS);
  let quiet = Infinity;
  let lost = 0;
  let took = 0;
  let soonest = Infinity;

  /** Keeps that a packet came, and whether it could be read. */
  function note(number: number, readable: boolean) {
    const newest = heard?.newest ?? number;
    const on = past(number, newest);
    const read = heard?.read ?? 0;
    const bit = readable ? 1 : 0;
    if (on > 0) {
      heard = {
        newest: number,
        read: ((on < HEARD_OF ? read << on : 0) & 255) | bit,
      };
    } else {
      heard = { newest, read: on > -HEARD_OF ? read | (bit << -on) : read };
    }
  }

  /** Learns what became of ours from what they say came. */
  function learn({ newest, read }: Heard, now: number) {
    for (let number = 0; number < NUMBERS; number++) {
      const fate = fates[number];
      const back = past(newest, number);
      if (!fate || back < 0) continue;
      if (back < HEARD_OF && (read >> back) & 1) {
        if (fate === 'came') continue;
        fates[number] = 'came';
        lost *= 0.96;
        // How long until we knew is only so for the one they told of first.
        if (back === 0) {
          const it = now - sentAt[number];
          took = took ? took + (it - took) / 4 : it;
          soonest = Math.min(soonest * 1.002, it);
        }
      } else if (fate === 'on its way') {
        fates[number] = 'lost';
        lost = lost * 0.96 + 0.04;
      }
    }
  }

  return {
    /** Takes a packet of theirs, whichever way it came; null when it has come before, or isn't one. */
    receive(bytes: Uint8Array, now: number): Brought | null {
      const packet = unpacked(bytes);
      if (!packet) return null;
      if (now - cameAt > LONG_GONE) {
        come.clear();
        voices.clear();
        lights.clear();
        heard = null;
        shown = -1;
      }
      cameAt = now;
      const { number, picture, voice, earlier } = packet;
      if (come.has(number)) return null;
      come.add(number);
      forgetOld(come, number);
      if (packet.heard) learn(packet.heard, now);

      const said: { number: number; coded: Uint8Array }[] = [];
      const say = (at: number, coded: Uint8Array | null) => {
        if (!coded || voices.has(at)) return;
        voices.add(at);
        said.push({ number: at, coded });
      };
      say((number + NUMBERS - 1) % NUMBERS, earlier);
      say(number, voice);
      forgetOld(voices, number);

      let light: Light | null = null;
      if (picture) {
        const before = picture.from === null ? null : lights.get(picture.from);
        // One that goes on from a picture we haven't got is no use: told so,
        // they go on from one we have.
        if (before === undefined) {
          note(number, false);
          telling = Math.min(telling, TELL_PICTURE);
          return { voice: said, light: null };
        }
        light = readLight(picture.coded, before);
        lights.set(number, light);
        forgetOld(lights, number);
      }
      note(number, true);
      if (picture) telling = Math.min(telling, TELL_PICTURE);
      else if (voice) telling = Math.min(telling, TELL_VOICE);
      // An older one, come late, may be gone on from but isn't how they look.
      if (light && shown >= 0 && past(number, shown) < 0) light = null;
      if (light) shown = number;
      return { voice: said, light };
    },

    /** The packet to send them this moment; null when there's nothing worth one. */
    pack(moment: Moment, now: number): Uint8Array<ArrayBuffer> | null {
      const { number, voice, picture } = moment;
      quiet++;
      telling--;
      const worth = voice || picture || quiet >= QUIET || telling <= 0;
      if (!worth) {
        fates[number] = undefined;
        return null;
      }
      const packet = {
        ...moment,
        heard,
        earlier: lost > REPEAT ? moment.earlier : null,
      };
      let bytes = packed(packet);
      if (bytes.length > MAX_PACKET)
        bytes = packed({ ...packet, earlier: null });
      fates[number] = 'on its way';
      sentAt[number] = now;
      quiet = 0;
      telling = Infinity;
      return bytes;
    },

    /** When a packet of theirs last came. */
    cameAt: () => cameAt,

    /** Whether they have what went under `number`: null while nobody knows. */
    got(number: number): boolean | null {
      const fate = fates[number];
      return fate === 'on its way' ? null : fate === 'came';
    },

    /** The share of packets lost on the way to them lately. */
    lost: () => lost,

    /** How much longer packets take to be heard of lately than the soonest did, in milliseconds. */
    late: () => (took ? took - soonest : 0),
  };
}
