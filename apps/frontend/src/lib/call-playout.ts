import {
  FRAME_LENGTH,
  NUMBERS,
  past,
  SOUND_RATE,
  VOICE_FRAMES,
} from '@msgr/media';

/*
 * When each packet of someone's voice plays. Packets take turns to be late,
 * so what's said is held back a little: as long as the latest of the last
 * few seconds needed, and no longer. That's changed in the pauses, where
 * nobody hears it, and in the middle of a word only when one came too late
 * to be played at all.
 *
 * It runs in the browser's audio thread, which asks for samples at exactly
 * the pace they're heard, so its count of them is the only clock here; and
 * once made it allocates nothing.
 */

/** Samples a packet moves on by; the rest of it overlaps the next. */
const PACKET = VOICE_FRAMES * FRAME_LENGTH;
/** And in all their numbers, once round. */
const ROUND = PACKET * NUMBERS;
const seconds = (of: number) => Math.round(of * SOUND_RATE);

/** How long before it's due the latest packet should be here. */
const SPARE = seconds(0.03);
/** The most a voice is held back: past this, a conversation is a walkie-talkie. */
const MOST_HELD = seconds(0.45);
/** Lateness is remembered for this long at least, and twice it at most. */
const REMEMBERED = seconds(5);
/** So many packets in a row that came too late to play weren't just unlucky. */
const GONE_FOR_GOOD = 3;
/** Samples held, a power of two: past the most held back, and a packet. */
const HELD = 8192;

export type Playout = ReturnType<typeof createPlayout>;

export function createPlayout() {
  const held = new Float32Array(HELD);
  /** Samples asked for so far: now. */
  let now = 0;
  /**
   * What's said at moment m of theirs is played at m + `held back`: theirs
   * counts from their packet 0, ours from the first sample asked for.
   */
  let back = 0;
  /** How late packets have been, m to when it came: the latest and the soonest, now and in the time before. */
  let latest = -Infinity;
  let latestBefore = -Infinity;
  let soonest = Infinity;
  let soonestBefore = Infinity;
  let since = 0;
  /** The newest packet's number, its moment, and how late it came. */
  let newest = -1;
  let moment = 0;
  let lately = 0;
  /** When the last of what's held will have played. */
  let end = 0;
  /** How many in a row came too late even for the most that's held back. */
  let missed = 0;

  /** Puts `samples` where they're due, over what's there; what's already due is lost. */
  function lay(samples: Float32Array, due: number) {
    for (let i = Math.max(0, now - due); i < samples.length; i++) {
      held[(due + i) & (HELD - 1)] += samples[i];
    }
    end = Math.max(end, due + samples.length);
  }

  /** How long to hold back so that the latest would have been in time. */
  function needed() {
    const late = Math.max(latest, latestBefore);
    const soon = Math.min(soonest, soonestBefore);
    return Math.min(late + SPARE, soon + MOST_HELD);
  }

  return {
    /** Packet `number`'s samples (`voiceSynthesizer`), to be played when they're due. */
    add(number: number, samples: Float32Array) {
      let theirs = 0;
      if (newest >= 0) {
        theirs = moment + past(number, newest) * PACKET;
        // Numbers go round while someone listens: it's the round that would
        // have it come about as late as the last did.
        theirs += Math.round((now - theirs - lately) / ROUND) * ROUND;
      }
      const late = now - theirs;
      if (newest < 0 || theirs > moment) {
        newest = number;
        moment = theirs;
        lately = late;
      }
      if (now - since > REMEMBERED) {
        latestBefore = latest;
        soonestBefore = soonest;
        latest = -Infinity;
        soonest = Infinity;
        since = now;
      }
      const ahead = back - late;
      const first = Math.min(soonest, soonestBefore);
      missed = late > first + MOST_HELD ? missed + 1 : 0;
      if (ahead > MOST_HELD || missed === GONE_FOR_GOOD) {
        // Far too soon: our own sound stood still a while. Or too late time
        // after time: theirs did. What was known of their timing no longer is.
        latestBefore = -Infinity;
        soonestBefore = Infinity;
        latest = soonest = late;
      }
      latest = Math.max(latest, late);
      soonest = Math.min(soonest, late);
      // In a pause nobody hears it change; otherwise it's only for one that
      // came too late to play, or too soon.
      if (end <= now || ahead < 0 || ahead > MOST_HELD) back = needed();
      lay(samples, theirs + back);
    },

    /** Adds the next of what's due to `out`. */
    mix(out: Float32Array) {
      for (let i = 0; i < out.length; i++, now++) {
        const at = now & (HELD - 1);
        out[i] += held[at];
        held[at] = 0;
      }
    },
  };
}
