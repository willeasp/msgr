import {
  EVEN,
  ONE,
  rangeDecoder,
  type RangeDecoder,
  type RangeEncoder,
} from './range-coder.js';

/*
 * The range coder as a call's packets use it: each is on its own, too short
 * to learn from nothing, so its odds start from ones learned beforehand
 * (learned.ts). Apart from range-coder.ts, so that only a call loads it.
 */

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

type LearnedOdds = ReturnType<typeof learnedOdds>;

/** Reads what `finishPacket` made. */
export const packetDecoder = (coded: Uint8Array) => rangeDecoder(coded, 4);

/**
 * Either end of a packet, so how it's laid out is written once: a writer is
 * given each bit and gives it back, a reader finds it, whatever it's given.
 */
export interface Coder {
  bit(context: number, bit: number): number;
  /** One as likely as not. */
  even(bit: number): number;
}

/** Writes a packet, from odds as they were learned. */
export function writing(range: RangeEncoder, odds: LearnedOdds): Coder {
  odds.reset();
  return {
    bit(context, bit) {
      range.code(odds, context, bit);
      return bit;
    },
    even(bit) {
      range.code(EVEN, 0, bit);
      return bit;
    },
  };
}

/** Reads one, from the same. */
export function reading(range: RangeDecoder, odds: LearnedOdds): Coder {
  odds.reset();
  return {
    bit: (context) => range.code(odds, context),
    even: () => range.code(EVEN, 0),
  };
}
