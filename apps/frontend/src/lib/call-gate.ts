import { FRAME_LENGTH } from '@msgr/media';

/*
 * Whether anyone's talking: what a call sends of a silence is nothing. A
 * room is never quite silent, so it's measured against the quietest it has
 * been lately, which follows a fan that starts and forgets one that stops.
 */

/** Below this it's silence, however quiet the room. */
const SILENCE = 0.0025;
/** How much louder than its room a voice is, at its loudest. */
const ABOVE = 3;
/** How much louder the room may seem to be each time nobody proves otherwise. */
const CREEP = 1.015;
/** Listens on so many moments after the last word: it may only be a breath. */
const LINGER = 3;

/** Hears a moment's samples at a time. */
export function createGate() {
  let room = SILENCE;
  let left = 0;
  return (samples: Float32Array): boolean => {
    let loudest = 0;
    let quietest = Infinity;
    for (let at = 0; at < samples.length; at += FRAME_LENGTH) {
      let sum = 0;
      const end = Math.min(samples.length, at + FRAME_LENGTH);
      for (let i = at; i < end; i++) sum += samples[i] * samples[i];
      const loudness = Math.sqrt(sum / (end - at));
      loudest = Math.max(loudest, loudness);
      quietest = Math.min(quietest, loudness);
    }
    room = Math.max(SILENCE / ABOVE, Math.min(room * CREEP, quietest));
    if (loudest > Math.max(SILENCE, room * ABOVE)) left = LINGER;
    else if (left > 0) left--;
    return left > 0;
  };
}
