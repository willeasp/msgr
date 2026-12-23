/*
 * Samples at one rate made samples at another, as they come: a call's voice
 * is 8,000 samples a second, a device's sound 44,100 or 48,000. Every new
 * sample is a weighted sum of the ones around its moment, by a windowed sinc
 * that lets through what both rates can carry and nothing above, where a
 * microphone's hiss would fold down into the voice.
 *
 * It runs in the browser's audio thread, so once made it allocates nothing.
 */

/** How many of the slower rate's samples each side of a moment it weighs. */
const REACH = 8;
/** Moments between two samples it has weights for; the nearest is used. */
const PHASES = 64;
/** How much of what the slower rate can carry passes untouched. */
const KEPT = 0.92;

/** The most samples `put` takes at once. */
const MOST = 1024;

export type Resampler = ReturnType<typeof createResampler>;

export function createResampler(from: number, to: number) {
  /** Samples of `from` for each of `to`. */
  const step = from / to;
  const reach = Math.ceil(REACH * Math.max(1, step));
  const width = reach * 2;
  const weights = weightsFor(Math.min(1, to / from) * KEPT, reach);
  const held = new Float32Array(MOST + width * 2);
  // What came before the first sample was silence.
  let count = reach;
  /** Where in `held` the next one's moment is. */
  let moment = reach;

  return {
    /** Takes `samples`, all of them. */
    put(samples: Float32Array) {
      // What's behind every moment to come makes room.
      const passed = Math.max(0, Math.floor(moment) - reach);
      if (passed > 0) {
        held.copyWithin(0, passed, count);
        count -= passed;
        moment -= passed;
      }
      held.set(samples, count);
      count += samples.length;
    },

    /** Fills `out` from `start` as far as the samples put so far go; gives where it got to. */
    take(out: Float32Array, start = 0): number {
      let at = start;
      for (; at < out.length; at++, moment += step) {
        const whole = Math.floor(moment);
        const phase = Math.round((moment - whole) * PHASES);
        const first = whole - reach + 1;
        if (first + width > count) break;
        const row = phase * width;
        let sum = 0;
        for (let i = 0; i < width; i++) {
          sum += held[first + i] * weights[row + i];
        }
        out[at] = sum;
      }
      return at;
    },
  };
}

/** A row of weights for each phase, the last a whole sample on. */
function weightsFor(cutoff: number, reach: number): Float32Array {
  const width = reach * 2;
  const weights = new Float32Array((PHASES + 1) * width);
  for (let phase = 0; phase <= PHASES; phase++) {
    let sum = 0;
    for (let i = 0; i < width; i++) {
      const away = i - reach + 1 - phase / PHASES;
      const x = Math.PI * away * cutoff;
      const sinc = x === 0 ? 1 : Math.sin(x) / x;
      const window = 0.5 + 0.5 * Math.cos((Math.PI * away) / reach);
      const weight = Math.abs(away) < reach ? sinc * window : 0;
      weights[phase * width + i] = weight;
      sum += weight;
    }
    for (let i = 0; i < width; i++) weights[phase * width + i] /= sum;
  }
  return weights;
}
