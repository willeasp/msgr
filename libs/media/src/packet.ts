import { FRAME_LENGTH } from './sound.js';

/*
 * What one end of a call sends another, about 8 times a second: a moment of
 * someone, how they looked and what they said, and what has been heard from
 * the other end. Packets get lost, so none needs another but the picture
 * its own goes on from, which its writer knows has arrived; and each says
 * which have. It leaves out whatever there's nothing of.
 */

/**
 * What the bytes of a packet mean, down to the odds they're coded with. Raise
 * it with any change to them: only ends that say the same can talk.
 */
export const CALL_VERSION = 1;

/**
 * The most bytes a packet may have, well inside what the internet carries
 * whole. A picture coded alone takes under 1 KB; a wilder one is coarser.
 */
export const MAX_PACKET = 1200;

/**
 * How long a packet's moment lasts, in milliseconds: one picture, about 8 a
 * second, as movies step, and what was said meanwhile.
 */
export const PACKET_MS = 120;
/** The frames of voice in it. */
export const VOICE_FRAMES = 6;
/** And samples. */
export const VOICE_SAMPLES = VOICE_FRAMES * FRAME_LENGTH;

/** Packets are numbered by their moment, sent or not, from 0 to 255 and round again. */
export const NUMBERS = 256;

/** How far `number` is past `other`, the shorter way round: back is negative. */
export const past = (number: number, other: number) =>
  ((number - other + NUMBERS * 1.5) % NUMBERS) - NUMBERS / 2;

/** Which of the other end's packets came. */
export interface Heard {
  readonly newest: number;
  /**
   * Bit n says that the one n before the newest did, and could be read: one
   * whose picture goes on from another that never came is no better than lost.
   */
  readonly read: number;
}
/** How many packets `Heard` tells of, the newest and those before it. */
export const HEARD_OF = 8;

export interface Packet {
  readonly number: number;
  /** Null until there's been any. */
  readonly heard: Heard | null;
  /** What was said (voice.ts). */
  readonly voice: Uint8Array | null;
  /** What was said the moment before, again, for when packets get lost. */
  readonly earlier: Uint8Array | null;
  readonly picture: {
    /** The packet whose picture it goes on from; null for one coded alone. */
    readonly from: number | null;
    /** The picture itself (light.ts). */
    readonly coded: Uint8Array;
  } | null;
}

// The second byte: what follows, in this order. Every part but the last has
// its length before it, 7 bits a byte, the lowest first.
const HEARD = 1;
const VOICE = 2;
const EARLIER = 4;
const PICTURE = 8;
const FROM = 16;
const KNOWN = HEARD | VOICE | EARLIER | PICTURE | FROM;

const lengthOf = (length: number) => (length < 128 ? 1 : 2);

export function packed({
  number,
  heard,
  voice,
  earlier,
  picture,
}: Packet): Uint8Array<ArrayBuffer> {
  const parts = [voice, earlier, picture?.coded].filter((part) => !!part);
  const from = picture?.from ?? null;
  const lengths = parts
    .slice(0, -1)
    .reduce((sum, part) => sum + lengthOf(part.length), 0);
  const bytes = new Uint8Array(
    2 +
      (heard ? 2 : 0) +
      (from !== null ? 1 : 0) +
      lengths +
      parts.reduce((sum, part) => sum + part.length, 0)
  );
  let at = 0;
  bytes[at++] = number;
  bytes[at++] =
    (heard ? HEARD : 0) |
    (voice ? VOICE : 0) |
    (earlier ? EARLIER : 0) |
    (picture ? PICTURE : 0) |
    (from !== null ? FROM : 0);
  if (heard) {
    bytes[at++] = heard.newest;
    bytes[at++] = heard.read;
  }
  if (from !== null) bytes[at++] = from;
  parts.forEach((part, i) => {
    const { length } = part;
    if (i < parts.length - 1) {
      if (lengthOf(length) === 2) bytes[at++] = (length & 127) | 128;
      bytes[at++] = lengthOf(length) === 2 ? length >> 7 : length;
    }
    bytes.set(part, at);
    at += length;
  });
  return bytes;
}

/** What's in a packet, sharing its bytes; null when it isn't one. */
export function unpacked(bytes: Uint8Array): Packet | null {
  if (bytes.length < 2 || bytes.length > MAX_PACKET) return null;
  const kinds = bytes[1];
  if (kinds & ~KNOWN || (kinds & FROM && !(kinds & PICTURE))) return null;
  let at = 2;
  let short = false;
  const next = () => {
    if (at >= bytes.length) short = true;
    return bytes[at++] ?? 0;
  };
  const heard: Heard | null =
    kinds & HEARD ? { newest: next(), read: next() } : null;
  const from = kinds & FROM ? next() : null;
  const part = (kind: number): Uint8Array | null => {
    if (!(kinds & kind)) return null;
    // Whether anything follows it: the last takes what's left.
    const more = (kinds & (VOICE | EARLIER | PICTURE)) >= kind * 2;
    let length = bytes.length - at;
    if (more) {
      length = next();
      if (length & 128) length = (length & 127) | (next() << 7);
    }
    if (length < 1 || at + length > bytes.length) short = true;
    const taken = bytes.subarray(at, at + length);
    at += length;
    return taken;
  };
  const voice = part(VOICE);
  const earlier = part(EARLIER);
  const coded = part(PICTURE);
  if (short || at !== bytes.length) return null;
  return {
    number: bytes[0],
    heard,
    voice,
    earlier,
    picture: coded && { from, coded },
  };
}
