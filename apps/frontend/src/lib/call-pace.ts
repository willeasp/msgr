import { COARSEST, PACKET_MS } from '@msgr/media';

/*
 * How much of a call goes to its pictures. They're given so many bytes a
 * second, less when the way there can't keep up, and are made as coarse as
 * that takes: rough while something moves, and finer and finer once it
 * stands still. The voice always goes first; it costs a third as much.
 */

/** Bytes a second for pictures: about 11 kbit/s, where more no longer shows. */
const MOST = 1350;
/** Less than this isn't worth looking at. */
const LEAST = 300;
/** Finer than this, all that's more is the camera's noise: ink on a screen shows neither. */
const FINE_ENOUGH = 34;
/** What a call starts with, before anything is known of the way there. */
const FIRST_COARSENESS = 56;

/** How many moments' worth may be saved up, for when everything moves at once. */
const SAVED = 4;

/** Packets this much later than they have been wait in line somewhere. */
const QUEUED_MS = 350;
/**
 * The share lost past which the way there is too narrow. Bad air loses one in
 * ten whatever is sent, and sending less of so little wouldn't help it.
 */
const TOO_MANY_LOST = 0.25;

export type Pace = ReturnType<typeof createPace>;

export function createPace() {
  let rate = MOST;
  let coarseness = FIRST_COARSENESS;
  /** Bytes there are to spend; what a big picture took beyond them, it owes. */
  let purse = (SAVED * MOST * PACKET_MS) / 1000;
  let eased = -Infinity;

  return {
    /** How coarse the next picture should be; null when it must wait its turn. */
    next(): number | null {
      const share = (rate * PACKET_MS) / 1000;
      purse = Math.min(share * SAVED, purse + share);
      return purse > 0 ? Math.round(coarseness) : null;
    },

    /** A picture was made and took so many bytes. */
    spent(bytes: number) {
      purse -= bytes;
      const share = (rate * PACKET_MS) / 1000;
      // Twice as coarse is a little less than half the bytes; go only part
      // of the way at once, since one picture isn't like the next.
      const off = Math.min(3, Math.max(0.5, (bytes + 8) / share));
      coarseness = Math.min(
        COARSEST,
        Math.max(FINE_ENOUGH, coarseness * Math.pow(off, 0.3))
      );
    },

    /**
     * How the way to whoever has it worst is doing: how late packets are
     * against the soonest they've been, and what share is lost. `people` are
     * how many each picture goes to.
     */
    feel(late: number, lost: number, people: number, now: number) {
      const most = MOST / Math.sqrt(Math.max(1, people));
      if (late > QUEUED_MS || lost > TOO_MANY_LOST) {
        // Once a second: what was sent before it eased is still on its way.
        if (now - eased < 1000) return;
        eased = now;
        rate = Math.max(LEAST, rate * 0.7);
      } else {
        rate = Math.min(most, rate * (1 + 0.05 * (PACKET_MS / 1000)));
      }
    },

    /** Bytes a second pictures may take now. */
    rate: () => rate,
  };
}
