import { LIGHT_SIDE, type Bits } from '@msgr/media';

/*
 * A call's light made ink, on the screen that shows it (ADR 0020): as a
 * movie is made (movie-making.ts), its levels stretched, its contrast lifted
 * where it's flat, its edges sharpened and then dithered steadily, so what
 * stands still doesn't shimmer. But it's made again eight times a second for
 * every person in the call, so it's all whole numbers, in arrays made once.
 */

const SIDE = LIGHT_SIDE;
const AREA = SIDE * SIDE;

/** White, in the units light is worked in; black is 0. */
const WHITE = 4096;

/** A pixel whose light has moved less than this since it was last decided stays as it is. */
const HOLD = 0.13 * WHITE;
/** How far its neighbours' errors may push a pixel past black or white. */
const PUSHED = WHITE / 2;

/** How far around a pixel its contrast is measured, either way. */
const AROUND = 9;

// What a picture is worked out in, holding nothing between two: one set does
// for everyone in the call.
const clear = new Int32Array(AREA);
const blurred = new Int32Array(AREA);
const across = new Int32Array(AREA);
const histogram = new Uint32Array(256);

/**
 * Makes one person's pictures ink, one after another, at `scale` dots for
 * each of the light's: 2 where they're shown large. The bits it gives are
 * the same ones every time, so paint them before the next.
 */
export function createInker(scale: 1 | 2) {
  const width = SIDE * scale;
  const bits: Bits = {
    width,
    height: width,
    bytes: new Uint8Array((width >> 3) * width),
  };
  /** The light each dot was last decided at; far from any before the first. */
  const decided = new Int16Array(width * width).fill(-WHITE);
  /** What each dot is owed by those above it, from the second on: in this row, and the two after it. */
  let owed = [0, 1, 2].map(() => new Int32Array(width + 1));
  const line = new Int32Array(width);
  let darkest = -1;
  let lightest = -1;

  /** The greys that become black and white, moving slowly so a room doesn't flicker. */
  function measure(light: Uint8Array) {
    histogram.fill(0);
    for (let i = 0; i < AREA; i += 3) histogram[light[i]]++;
    const few = AREA / 3 / 50;
    let dark = 0;
    for (let seen = 0; dark < 255; dark++) {
      seen += histogram[dark];
      if (seen >= few) break;
    }
    let bright = 255;
    for (let seen = 0; bright > 0; bright--) {
      seen += histogram[bright];
      if (seen >= few) break;
    }
    // Next to no spread, like a lens cap: nothing to stretch.
    if (bright - dark < 24) [dark, bright] = [0, 255];
    const first = darkest < 0;
    darkest = first ? dark : darkest + (dark - darkest) / 8;
    lightest = first ? bright : lightest + (bright - lightest) / 8;
  }

  /** `clear` averaged with everything `reach` around it, twice over, into `blurred`. */
  function blur(reach: number) {
    boxes(clear, across, reach);
    boxes(across, blurred, reach);
  }

  /** Stretches the light, lifts its contrast and sharpens it, into `clear`. */
  function clarify(light: Uint8Array) {
    const stretch = Math.round((WHITE * 256) / (lightest - darkest));
    const black = Math.round(darkest);
    for (let i = 0; i < AREA; i++) {
      const v = ((light[i] - black) * stretch) >> 8;
      clear[i] = v < 0 ? 0 : v > WHITE ? WHITE : v;
    }
    blur(AROUND);
    for (let i = 0; i < AREA; i++) {
      clear[i] += ((clear[i] - blurred[i]) * 230) >> 8;
    }
    blur(1);
    for (let i = 0; i < AREA; i++) {
      const v = clear[i] + (((clear[i] - blurred[i]) * 180) >> 8);
      clear[i] = v < 0 ? 0 : v > WHITE ? WHITE : v;
    }
  }

  /** Row `y` of the dots, the light between two pixels drawn as a line. */
  function lay(y: number) {
    if (scale === 1) {
      line.set(clear.subarray(y * SIDE, (y + 1) * SIDE));
      return;
    }
    // Dots sit a quarter of a pixel either side of each pixel's middle.
    const row = y >> 1;
    const near = row * SIDE;
    const far =
      Math.min(SIDE - 1, Math.max(0, y & 1 ? row + 1 : row - 1)) * SIDE;
    let now = 3 * clear[near] + clear[far];
    let before = now;
    for (let x = 0; x < SIDE; x++) {
      const next = x < SIDE - 1 ? x + 1 : x;
      const after = 3 * clear[near + next] + clear[far + next];
      line[x * 2] = (3 * now + before) >> 4;
      line[x * 2 + 1] = (3 * now + after) >> 4;
      before = now;
      now = after;
    }
  }

  return (light: Uint8Array): Bits => {
    measure(light);
    clarify(light);
    const { bytes } = bits;
    for (const row of owed) row.fill(0);
    let at = 0;
    for (let y = 0; y < width; y++) {
      lay(y);
      const [now, next, last] = owed;
      let byte = 0;
      /** The eight dots around `x`, as they were. */
      let kept = 0;
      // What the last dot owes, and the one before it, which both go to the
      // two after them and to the row below.
      let one = 0;
      let two = 0;
      for (let x = 0; x < width; x++, at++) {
        if ((x & 7) === 0) kept = bytes[at >> 3];
        const v = line[x];
        let old = v + now[x + 1] + one + two;
        // Dots kept as they were can push the error far; bound it.
        if (old < -PUSHED) old = -PUSHED;
        else if (old > WHITE + PUSHED) old = WHITE + PUSHED;
        const moved = v - decided[at];
        let ink: number;
        if (moved < HOLD && moved > -HOLD) {
          ink = (kept >> (7 - (x & 7))) & 1;
        } else {
          // 1 where it's darker than halfway: without a branch, since which
          // way a dithered dot goes is anyone's guess, a processor's too.
          ink = (old - WHITE / 2) >>> 31;
          decided[at] = v;
        }
        byte = (byte << 1) | ink;
        // Atkinson's: an eighth each to six neighbours, of 6/10 of the error.
        const error = ((old - WHITE + ink * WHITE) * 77) >> 10;
        next[x] += error + one + two;
        last[x + 1] = error;
        two = one;
        one = error;
        if ((x & 7) === 7) {
          bytes[at >> 3] = byte;
          byte = 0;
        }
      }
      next[width] += one + two;
      owed = [next, last, now];
    }
    return bits;
  };
}

/** Each row of `from` averaged over `reach` either side, edges drawn out, and laid on its side in `to`. */
function boxes(from: Int32Array, to: Int32Array, reach: number) {
  const share = Math.round(65536 / (2 * reach + 1));
  for (let y = 0; y < SIDE; y++) {
    const start = y * SIDE;
    const end = start + SIDE - 1;
    let sum = from[start] * (reach + 1);
    for (let i = 1; i <= reach; i++) sum += from[start + i];
    for (let x = 0; x < SIDE; x++) {
      // Divided by 65,536, towards nought.
      const v = sum * share;
      to[x * SIDE + y] = (v + ((v >> 31) & 65535)) >> 16;
      const on = start + x + reach + 1;
      const off = start + x - reach;
      sum += from[on < end ? on : end] - from[off > start ? off : start];
    }
  }
}
