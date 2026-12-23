/*
 * A binary range coder (LZMA's), shared by everything here that's coded.
 * Each bit is coded with the odds its context has learned. A movie or a
 * sound learns from nothing as it goes (`adaptiveOdds`); a call's packets,
 * too short for that, start from odds learned beforehand (`learnedOdds`).
 */

const TOP = 1 << 24;
const PROBABILITY_BITS = 12;
const ONE = 1 << PROBABILITY_BITS;

/** What each context has seen, and so the odds of its next bit. */
export interface Odds {
  /** The chance of a 0, out of 4096, never certain either way. */
  zero(context: number): number;
  saw(context: number, bit: number): void;
}

/**
 * Odds for `contexts` contexts, each counting the zeros and ones it has
 * seen, and halving both past `limit` so its odds follow what's being coded
 * as it changes.
 */
export function adaptiveOdds(contexts: number, limit: number): Odds {
  const zeros = new Uint16Array(contexts);
  const ones = new Uint16Array(contexts);
  return {
    zero(context) {
      const z = zeros[context];
      const p = Math.floor(((2 * z + 1) * ONE) / (2 * (z + ones[context]) + 2));
      return Math.min(ONE - 1, Math.max(1, p));
    },
    saw(context, bit) {
      if (bit) ones[context]++;
      else zeros[context]++;
      if (zeros[context] + ones[context] > limit) {
        zeros[context] = (zeros[context] + 1) >> 1;
        ones[context] = (ones[context] + 1) >> 1;
      }
    },
  };
}

/** The odds of a sign, or of anything else as likely as not. */
export const EVEN: Odds = { zero: () => ONE / 2, saw: () => undefined };

/** What odds learned beforehand are out of: 0 is as good as never, 256 always. */
export const LEARNED_SCALE = 256;

/**
 * Odds that start from `learned`, each context's chance of a 1 out of 256,
 * and lean a 2^`stiffness`th of the way towards each bit they see. `reset`
 * sets them back to where they started, for the next packet.
 */
export function learnedOdds(learned: Uint8Array, stiffness: number) {
  // The chance of a 1, out of 65,536.
  const start = Uint16Array.from(learned, (odds) => odds * 256 + 128);
  const ones = Uint16Array.from(start);
  return {
    zero: (context: number) =>
      Math.min(ONE - 1, Math.max(1, ONE - (ones[context] >> 4))),
    saw(context: number, bit: number) {
      const now = ones[context];
      ones[context] = bit
        ? now + ((65535 - now) >> stiffness)
        : now - (now >> stiffness);
    },
    reset() {
      ones.set(start);
    },
  };
}

export interface RangeEncoder {
  /** Codes `bit` in `context`, then teaches the context it. */
  code(odds: Odds, context: number, bit: number): void;
  /** Every byte coded, once the last bits are flushed. */
  finish(): Uint8Array<ArrayBuffer>;
  /**
   * The same in as few bytes as still decode, for `packetDecoder`: a call
   * sends many short packets, where `finish`'s five spare bytes add up.
   */
  finishPacket(): Uint8Array<ArrayBuffer>;
}

export function rangeEncoder(): RangeEncoder {
  const out: number[] = [];
  let low = 0;
  let range = 0xffffffff;
  let cache = 0;
  let pending = 1;
  // Hands on the top byte of `low` once a carry can no longer reach it.
  const shiftLow = () => {
    if (low < 0xff000000 || low >= 0x100000000) {
      const carry = low >= 0x100000000 ? 1 : 0;
      let byte = cache;
      do {
        out.push((byte + carry) & 0xff);
        byte = 0xff;
      } while (--pending !== 0);
      cache = (low >>> 24) & 0xff;
    }
    pending++;
    low = (low & 0x00ffffff) * 256;
  };
  return {
    code(odds, context, bit) {
      const bound = (range >>> PROBABILITY_BITS) * odds.zero(context);
      if (bit) {
        low += bound;
        range -= bound;
      } else {
        range = bound;
      }
      odds.saw(context, bit);
      while (range < TOP) {
        range = (range * 256) >>> 0;
        shiftLow();
      }
    },
    finish() {
      for (let i = 0; i < 5; i++) shiftLow();
      return Uint8Array.from(out);
    },
    finishPacket() {
      // Any number from `low` up to `low + range` decodes the same; the range
      // is never under 2^24, so one of them ends in three zero bytes, and
      // zeros at the end needn't be sent: past it, every byte reads as zero.
      low = Math.floor((low + range - 1) / TOP) * TOP;
      for (let i = 0; i < 5; i++) shiftLow();
      let end = out.length;
      while (end > 1 && out[end - 1] === 0) end--;
      // The first byte only holds a carry that never comes: always zero.
      return Uint8Array.from(out.slice(1, end));
    },
  };
}

export interface RangeDecoder {
  /** The next bit, read in `context`, which then learns it. */
  code(odds: Odds, context: number): number;
}

/** Reads what `finishPacket` made. */
export const packetDecoder = (coded: Uint8Array) => rangeDecoder(coded, 4);

/**
 * Reads `coded`, whose first `head` bytes set it going; past its end, every
 * byte reads as zero.
 */
export function rangeDecoder(coded: Uint8Array, head = 5): RangeDecoder {
  let position = 0;
  const next = () => (position < coded.length ? coded[position++] : 0);
  let range = 0xffffffff;
  let code = 0;
  for (let i = 0; i < head; i++) code = (code * 256 + next()) >>> 0;
  return {
    code(odds, context) {
      const bound = (range >>> PROBABILITY_BITS) * odds.zero(context);
      let bit = 0;
      if (code < bound) {
        range = bound;
      } else {
        code -= bound;
        range -= bound;
        bit = 1;
      }
      odds.saw(context, bit);
      while (range < TOP) {
        range = (range * 256) >>> 0;
        code = (code * 256 + next()) >>> 0;
      }
      return bit;
    },
  };
}
