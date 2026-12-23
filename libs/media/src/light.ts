import {
  EVEN,
  LEARNED_SCALE,
  learnedOdds,
  packetDecoder,
  rangeEncoder,
  type RangeDecoder,
  type RangeEncoder,
} from './range-coder.js';
import { PICTURE_ODDS } from './learned.js';

/*
 * A call's pictures are sent as light, not ink: a small grey square, coded
 * coarsely, that every screen dithers for itself. Dots are nearly noise the
 * moment anything moves, so they cost three to five times what the light
 * they were made from does, and dithering hides what coarse light loses.
 *
 * It's a small video codec. A picture is 16 × 16 blocks of 8 × 8, each
 * foretold from the picture before (where it's going, to half a pixel) or
 * from its neighbours, with what's left turned into frequencies, rounded to
 * steps and coded with the range coder. Which way is worth its bytes is
 * weighed block by block; what stands still costs a fraction of a bit.
 *
 * Each picture is coded on its own but for the one it's `before`, which its
 * writer chooses: one the reader is known to have. The odds start from ones
 * learned beforehand (learned.ts), so nothing else needs to have arrived.
 *
 * Everything a reader does is whole numbers, so both ends make exactly the
 * same light on any machine, and neither drifts from the other. The work is
 * the same whatever the bytes.
 */

/** Grey levels, row after row, 0 for black to 255 for white: `LIGHT_SIDE` squared of them. */
export type Light = Uint8Array<ArrayBuffer>;

/** A call's pictures are squares, this many pixels a side, however the camera is held. */
export const LIGHT_SIDE = 128;

/** How coarsely light may be rounded: bigger is smaller and rougher. */
export const FINEST = 16;
export const COARSEST = 112;

const SIDE = LIGHT_SIDE;
const AREA = SIDE * SIDE;
const BLOCK = 8;
/** Blocks a row, and rows of them. */
const ACROSS = SIDE / BLOCK;
/** Pixels in a block, and frequencies. */
const CELLS = BLOCK * BLOCK;

// ---------------------------------------------------------------------------
// Frequencies: HEVC's 8-point transform, a cosine transform in whole numbers.

/** There and back multiplies by 2^15 in each direction. */
const TRANSFORM_BITS = 15;

const rows = new Int32Array(CELLS);

/**
 * The frequencies of a block of differences, each 2^15 times too big. For
 * the writer alone. Eight in a line at a time, across then down, sums and
 * differences of opposite ends first: a third of the multiplying.
 */
function analyse(differences: Int32Array, spectrum: Int32Array) {
  for (let pass = 0; pass < 2; pass++) {
    const from = pass ? rows : differences;
    const to = pass ? spectrum : rows;
    const next = pass ? BLOCK : 1;
    const line = pass ? 1 : BLOCK;
    for (let l = 0; l < BLOCK; l++) {
      const i = l * line;
      const d0 = from[i];
      const d1 = from[i + next];
      const d2 = from[i + 2 * next];
      const d3 = from[i + 3 * next];
      const d4 = from[i + 4 * next];
      const d5 = from[i + 5 * next];
      const d6 = from[i + 6 * next];
      const d7 = from[i + 7 * next];
      const s0 = d0 + d7;
      const s1 = d1 + d6;
      const s2 = d2 + d5;
      const s3 = d3 + d4;
      const a0 = d0 - d7;
      const a1 = d1 - d6;
      const a2 = d2 - d5;
      const a3 = d3 - d4;
      to[i] = 64 * (s0 + s1 + s2 + s3);
      to[i + next] = 89 * a0 + 75 * a1 + 50 * a2 + 18 * a3;
      to[i + 2 * next] = 83 * (s0 - s3) + 36 * (s1 - s2);
      to[i + 3 * next] = 75 * a0 - 18 * a1 - 89 * a2 - 50 * a3;
      to[i + 4 * next] = 64 * (s0 - s1 - s2 + s3);
      to[i + 5 * next] = 50 * a0 - 89 * a1 + 18 * a2 + 75 * a3;
      to[i + 6 * next] = 36 * (s0 - s3) - 83 * (s1 - s2);
      to[i + 7 * next] = 18 * a0 - 50 * a1 + 75 * a2 - 89 * a3;
    }
  }
}

const columns = new Int32Array(CELLS);

/**
 * The differences some whole frequencies make. No level times step exceeds
 * 3,600 (`MAX_LEVEL`, `stepsOf`), and no column of the transform adds up to
 * more than 480, so nothing here leaves 32 bits.
 */
function synthesize(frequencies: Int32Array, differences: Int32Array) {
  for (let x = 0; x < BLOCK; x++) {
    const f0 = frequencies[x] * 64;
    const f1 = frequencies[x + 8];
    const f2 = frequencies[x + 16];
    const f3 = frequencies[x + 24];
    const f4 = frequencies[x + 32] * 64;
    const f5 = frequencies[x + 40];
    const f6 = frequencies[x + 48];
    const f7 = frequencies[x + 56];
    const near = f2 * 83 + f6 * 36;
    const far = f2 * 36 - f6 * 83;
    const e0 = f0 + f4 + near;
    const e1 = f0 - f4 + far;
    const e2 = f0 - f4 - far;
    const e3 = f0 + f4 - near;
    const o0 = f1 * 89 + f3 * 75 + f5 * 50 + f7 * 18;
    const o1 = f1 * 75 - f3 * 18 - f5 * 89 - f7 * 50;
    const o2 = f1 * 50 - f3 * 89 + f5 * 18 + f7 * 75;
    const o3 = f1 * 18 - f3 * 50 + f5 * 75 - f7 * 89;
    columns[x] = e0 + o0;
    columns[x + 8] = e1 + o1;
    columns[x + 16] = e2 + o2;
    columns[x + 24] = e3 + o3;
    columns[x + 32] = e3 - o3;
    columns[x + 40] = e2 - o2;
    columns[x + 48] = e1 - o1;
    columns[x + 56] = e0 - o0;
  }
  const half = 1 << (TRANSFORM_BITS - 1);
  for (let y = 0; y < CELLS; y += BLOCK) {
    const f0 = columns[y] * 64 + half;
    const f1 = columns[y + 1];
    const f2 = columns[y + 2];
    const f3 = columns[y + 3];
    const f4 = columns[y + 4] * 64;
    const f5 = columns[y + 5];
    const f6 = columns[y + 6];
    const f7 = columns[y + 7];
    const near = f2 * 83 + f6 * 36;
    const far = f2 * 36 - f6 * 83;
    const e0 = f0 + f4 + near;
    const e1 = f0 - f4 + far;
    const e2 = f0 - f4 - far;
    const e3 = f0 + f4 - near;
    const o0 = f1 * 89 + f3 * 75 + f5 * 50 + f7 * 18;
    const o1 = f1 * 75 - f3 * 18 - f5 * 89 - f7 * 50;
    const o2 = f1 * 50 - f3 * 89 + f5 * 18 + f7 * 75;
    const o3 = f1 * 18 - f3 * 50 + f5 * 75 - f7 * 89;
    differences[y] = (e0 + o0) >> TRANSFORM_BITS;
    differences[y + 1] = (e1 + o1) >> TRANSFORM_BITS;
    differences[y + 2] = (e2 + o2) >> TRANSFORM_BITS;
    differences[y + 3] = (e3 + o3) >> TRANSFORM_BITS;
    differences[y + 4] = (e3 - o3) >> TRANSFORM_BITS;
    differences[y + 5] = (e2 - o2) >> TRANSFORM_BITS;
    differences[y + 6] = (e1 - o1) >> TRANSFORM_BITS;
    differences[y + 7] = (e0 - o0) >> TRANSFORM_BITS;
  }
}

/** The frequencies from lowest to highest, in the zigzag JPEG reads them. */
const ZIGZAG = Uint8Array.from(
  Array.from({ length: CELLS }, (_, i) => i).sort((a, b) => {
    const [ay, ax, by, bx] = [a >> 3, a & 7, b >> 3, b & 7];
    const diagonal = ay + ax - (by + bx);
    return diagonal || ((ay + ax) & 1 ? ay - by : ax - bx);
  })
);

/** How far apart each frequency's levels are: twice as far at the highest, where eyes forgive most. */
const stepsOf = (coarseness: number, steps: Int32Array) => {
  for (let i = 0; i < CELLS; i++) {
    steps[i] =
      coarseness + Math.round((coarseness * ((i >> 3) + (i & 7))) / 14);
  }
};

// ---------------------------------------------------------------------------
// What's coded, and in which context.

/** A level is at most this, either way: enough for the biggest difference at the finest step. */
const MAX_LEVEL = 16;
/** Motion reaches this far, in half pixels, from where a block is. */
const REACH = 31;

/** Whether a block differs from where it was foretold to be, by how many of its neighbours do. */
const CHANGED = 0;
/** Whether a changed block is foretold by its neighbours rather than the picture before. */
const WITHIN = 3;
/** A motion's distance from the one foretold, across then down: 7 contexts each. */
const MOTION = 4;
/** Whether anything is left once a block is foretold, by which way it was. */
const LEFT = MOTION + 14;
/** Whether a frequency has a level, by how high it is and the level before it. */
const LEVEL = LEFT + 2;
const HEIGHTS = 16;
/** Whether a level is more than one, by how high it is; then how much more. */
const MORE = LEVEL + HEIGHTS * 3;
const MUCH_MORE = MORE + 6;
/** Whether a level is the block's last. */
const LAST = MUCH_MORE + MAX_LEVEL - 1;
export const PICTURE_CONTEXTS = LAST + HEIGHTS;

/** How slowly a picture's odds leave the ones it started from. */
const STIFFNESS = 5;

/**
 * Either end of the coder, so what a picture says is written once: a writer
 * gives each bit and gets it back, a reader is given it.
 */
type Bit = (context: number, bit: number) => number;
interface Coder {
  bit: Bit;
  /** As likely as not. */
  even: (bit: number) => number;
}

/** Exported for scripts/learn.ts, which counts what each context sees. */
export const pictureOdds = learnedOdds(PICTURE_ODDS, STIFFNESS);

function writer(range: RangeEncoder): Coder {
  pictureOdds.reset();
  return {
    bit(context, bit) {
      range.code(pictureOdds, context, bit);
      return bit;
    },
    even(bit) {
      range.code(EVEN, 0, bit);
      return bit;
    },
  };
}

function reader(range: RangeDecoder): Coder {
  pictureOdds.reset();
  return {
    bit: (context) => range.code(pictureOdds, context),
    even: () => range.code(EVEN, 0),
  };
}

/** A whole number either side of nought: whether it's nought, its size's length, its size, its sign. */
function codeMotion(coder: Coder, context: number, value: number): number {
  if (!coder.bit(context, value ? 1 : 0)) return 0;
  const size = Math.abs(value);
  let length = 0;
  while (
    length < 6 &&
    coder.bit(context + 1 + Math.min(length, 5), size >> (length + 1) ? 1 : 0)
  ) {
    length++;
  }
  let read = 1;
  for (let i = length - 1; i >= 0; i--) {
    read = read * 2 + coder.even((size >> i) & 1);
  }
  return coder.even(value < 0 ? 1 : 0) ? -read : read;
}

/** A block's levels, lowest frequency first, up to its last; there's at least one. */
function codeLevels(coder: Coder, levels: Int32Array) {
  let last = CELLS - 1;
  while (last > 0 && levels[ZIGZAG[last]] === 0) last--;
  let before = 0;
  for (let i = 0; i < CELLS; i++) {
    const at = ZIGZAG[i];
    const height = Math.min(i, HEIGHTS - 1);
    const size = Math.abs(levels[at]);
    if (!coder.bit(LEVEL + height * 3 + before, size ? 1 : 0)) {
      levels[at] = 0;
      before = 0;
      continue;
    }
    let read = 1;
    if (coder.bit(MORE + Math.min(i, 5), size > 1 ? 1 : 0)) {
      read = 2;
      while (
        read < MAX_LEVEL &&
        coder.bit(MUCH_MORE + read - 2, size > read ? 1 : 0)
      ) {
        read++;
      }
    }
    levels[at] = coder.even(levels[at] < 0 ? 1 : 0) ? -read : read;
    before = Math.min(2, read);
    if (coder.bit(LAST + height, i >= last ? 1 : 0)) return;
  }
}

/** What codes a bit costs, in bits, at the odds every picture starts with. */
const COSTS = [0, 1].map((bit) =>
  Float32Array.from(PICTURE_ODDS, (ones) => {
    const chance = (ones + 0.5) / LEARNED_SCALE;
    return -Math.log2(bit ? chance : 1 - chance);
  })
);
/** A coder that writes nothing, and only adds up what it would cost. */
const price = { bits: 0 };
const pricing: Coder = {
  bit(context, bit) {
    price.bits += COSTS[bit][context];
    return bit;
  },
  even(bit) {
    price.bits++;
    return bit;
  },
};

// ---------------------------------------------------------------------------
// Blocks: foretelling one, and what both ends remember of those before it.

/** The light where the block at `at` was, `x` and `y` half pixels away, into `into`. */
function moved(
  before: Uint8Array,
  at: number,
  x: number,
  y: number,
  into: Int32Array
) {
  let from = at + (y >> 1) * SIDE + (x >> 1);
  const right = x & 1;
  const down = (y & 1) * SIDE;
  let i = 0;
  if (!right && !down) {
    for (let row = 0; row < BLOCK; row++, from += SIDE - BLOCK) {
      for (let n = 0; n < BLOCK; n++) into[i++] = before[from++];
    }
    return;
  }
  for (let row = 0; row < BLOCK; row++, from += SIDE - BLOCK) {
    for (let n = 0; n < BLOCK; n++, from++) {
      into[i++] =
        (before[from] +
          before[from + right] +
          before[from + down] +
          before[from + down + right] +
          2) >>
        2;
    }
  }
}

/** The average of the light just above and to the left of a block, all over it. */
function neighbouring(light: Uint8Array, block: number, into: Int32Array) {
  const at = positionOf(block);
  let sum = 0;
  let count = 0;
  if (block >= ACROSS) {
    for (let n = 0; n < BLOCK; n++) sum += light[at - SIDE + n];
    count += BLOCK;
  }
  if (block % ACROSS) {
    for (let n = 0; n < BLOCK; n++) sum += light[at + n * SIDE - 1];
    count += BLOCK;
  }
  into.fill(count ? Math.floor((sum + count / 2) / count) : 128);
}

const positionOf = (block: number) =>
  Math.floor(block / ACROSS) * BLOCK * SIDE + (block % ACROSS) * BLOCK;

/** Whether a block moved there still lies within the picture. */
const within = (block: number, x: number, y: number) => {
  const left = (block % ACROSS) * BLOCK * 2 + x;
  const top = Math.floor(block / ACROSS) * BLOCK * 2 + y;
  const most = (SIDE - BLOCK) * 2;
  return left >= 0 && left <= most && top >= 0 && top <= most;
};

/** What the blocks so far did, by which the next is foretold. */
const motionX = new Int32Array(ACROSS * ACROSS);
const motionY = new Int32Array(ACROSS * ACROSS);
const changed = new Uint8Array(ACROSS * ACROSS);

const middle = (a: number, b: number, c: number) =>
  Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));

/** Where a block is likely going: the middle one of its neighbours' motions. */
function likely(motion: Int32Array, block: number): number {
  const column = block % ACROSS;
  const left = column ? motion[block - 1] : 0;
  if (block < ACROSS) return left;
  const above = motion[block - ACROSS];
  const corner = column < ACROSS - 1 ? motion[block - ACROSS + 1] : 0;
  return middle(left, above, corner);
}

const changedNear = (block: number) =>
  (block % ACROSS ? changed[block - 1] : 0) +
  (block >= ACROSS ? changed[block - ACROSS] : 0);

/** One way to make a block: what's coded of it, and the light it gives. */
interface Way {
  kind: 'same' | 'moved' | 'within';
  x: number;
  y: number;
  /** Whether it has levels, or is only what was foretold. */
  left: boolean;
  readonly levels: Int32Array;
  readonly light: Int32Array;
}
const newWay = (): Way => ({
  kind: 'same',
  x: 0,
  y: 0,
  left: false,
  levels: new Int32Array(CELLS),
  light: new Int32Array(CELLS),
});

/** Codes how a block is made, from where it was likely going; a reader fills `way` in. */
function codeWay(
  coder: Coder,
  way: Way,
  block: number,
  first: boolean,
  likelyX: number,
  likelyY: number
) {
  if (first) {
    way.kind = 'within';
  } else if (
    !coder.bit(CHANGED + changedNear(block), way.kind === 'same' ? 0 : 1)
  ) {
    way.kind = 'same';
    way.x = likelyX;
    way.y = likelyY;
    way.left = false;
    return;
  } else {
    way.kind = coder.bit(WITHIN, way.kind === 'within' ? 1 : 0)
      ? 'within'
      : 'moved';
  }
  if (way.kind === 'moved') {
    way.x = likelyX + codeMotion(coder, MOTION, way.x - likelyX);
    way.y = likelyY + codeMotion(coder, MOTION + 7, way.y - likelyY);
  } else {
    way.x = 0;
    way.y = 0;
  }
  way.left =
    coder.bit(LEFT + (way.kind === 'moved' ? 0 : 1), way.left ? 1 : 0) === 1;
  if (way.left) codeLevels(coder, way.levels);
}

const steps = new Int32Array(CELLS);
const frequencies = new Int32Array(CELLS);
const differences = new Int32Array(CELLS);

const clamped = (light: number) => (light < 0 ? 0 : light > 255 ? 255 : light);

/** Adds what the way's levels say to the light it foretold. */
function finish(way: Way) {
  if (!way.left) return;
  for (let i = 0; i < CELLS; i++) frequencies[i] = way.levels[i] * steps[i];
  synthesize(frequencies, differences);
  for (let i = 0; i < CELLS; i++) {
    way.light[i] = clamped(way.light[i] + differences[i]);
  }
}

/** Puts the block in the picture, and remembers how it was made. */
function place(way: Way, block: number, light: Uint8Array) {
  motionX[block] = way.x;
  motionY[block] = way.y;
  changed[block] = way.kind === 'same' ? 0 : 1;
  let to = positionOf(block);
  for (let i = 0; i < CELLS; to += SIDE - BLOCK) {
    for (let n = 0; n < BLOCK; n++) light[to++] = way.light[i++];
  }
}

/**
 * Where a block was likely going, unless that's off the picture: then
 * nowhere. Both ends ask it of the same blocks, so it's never said.
 */
function likelyMotion(block: number): readonly [number, number] {
  const x = likely(motionX, block);
  const y = likely(motionY, block);
  return within(block, x, y) ? [x, y] : [0, 0];
}

// ---------------------------------------------------------------------------
// Reading

const read = newWay();

/**
 * The light in `coded`, which goes on from `before`: null for a picture that
 * was coded alone. Any bytes give a picture, for the same bounded work.
 */
export function readLight(coded: Uint8Array, before: Light | null): Light {
  const light = new Uint8Array(AREA);
  stepsOf(Math.min(COARSEST, Math.max(FINEST, coded[0] ?? 0)), steps);
  const coder = reader(packetDecoder(coded.subarray(1)));
  for (let block = 0; block < ACROSS * ACROSS; block++) {
    const [likelyX, likelyY] = likelyMotion(block);
    read.levels.fill(0);
    codeWay(coder, read, block, !before, likelyX, likelyY);
    if (!before || read.kind === 'within') {
      neighbouring(light, block, read.light);
    } else {
      // Only bytes nobody wrote say a block went off the picture.
      if (!within(block, read.x, read.y)) read.x = read.y = 0;
      moved(before, positionOf(block), read.x, read.y, read.light);
    }
    finish(read);
    place(read, block, light);
  }
  return light;
}

// ---------------------------------------------------------------------------
// Writing: every way worth trying, and the one that's worth its bytes.

/** A picture as it's sent, and the light its reader will make of it. */
export interface Shot {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly light: Light;
  /** False when it only says that nothing has changed. */
  readonly changed: boolean;
}

/** A frequency under this much of a step rounds to nothing: more do than would to the nearest, which costs less. */
const ROUND = 0.36;
/** What a bit is worth in squared error, for each squared step of coarseness. */
const BIT_WORTH = 0.12;

/** A block this close to where it was likely going, in bits, isn't looked for elsewhere. */
const GOOD_ENOUGH = 16;
/** Nor is one this close, wherever it went, foretold from its neighbours. */
const WORTH_STARTING_OVER = 16;

const wanted = new Int32Array(CELLS);
const spectrum = new Int32Array(CELLS);
/** How many of its steps each unit of `spectrum` is. */
const perStep = new Float64Array(CELLS);
let best = newWay();
let other = newWay();

/** How far the block moved there is from what's wanted; given up on past `most`. */
function apart(
  before: Uint8Array,
  at: number,
  x: number,
  y: number,
  most: number
): number {
  let from = at + (y >> 1) * SIDE + (x >> 1);
  const right = x & 1;
  const down = (y & 1) * SIDE;
  const whole = !right && !down;
  let sum = 0;
  let i = 0;
  for (let row = 0; row < BLOCK && sum < most; row++, from += SIDE - BLOCK) {
    for (let n = 0; n < BLOCK; n++, from++) {
      const light = whole
        ? before[from]
        : (before[from] +
            before[from + right] +
            before[from + down] +
            before[from + down + right] +
            2) >>
          2;
      const d = wanted[i++] - light;
      sum += d < 0 ? -d : d;
    }
  }
  return sum;
}

const AROUND = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** Where the block most likely came from: downhill from where it was foretold, in ever smaller steps. */
function search(
  before: Uint8Array,
  block: number,
  likelyX: number,
  likelyY: number
): readonly [number, number] {
  const at = positionOf(block);
  let x = 0;
  let y = 0;
  let least = apart(before, at, 0, 0, Infinity);
  const foretold = apart(before, at, likelyX, likelyY, least + 1);
  if (foretold <= least) [x, y, least] = [likelyX, likelyY, foretold];
  for (let step = 8; step >= 1; step >>= 1) {
    for (let found = true; found; ) {
      found = false;
      for (const [across, down] of AROUND) {
        const toX = x + across * step;
        const toY = y + down * step;
        if (Math.max(Math.abs(toX), Math.abs(toY)) > REACH) continue;
        if (!within(block, toX, toY)) continue;
        // A nearer match must be nearer by more than its motion costs.
        const sum = apart(before, at, toX, toY, least - 2);
        if (sum >= least - 2) continue;
        [x, y, least, found] = [toX, toY, sum, true];
      }
    }
  }
  return [x, y];
}

/** Rounds what's left once the way has foretold its light. */
function round(way: Way) {
  const { levels, light } = way;
  for (let i = 0; i < CELLS; i++) differences[i] = wanted[i] - light[i];
  analyse(differences, spectrum);
  let left = 0;
  for (let i = 0; i < CELLS; i++) {
    const frequency = spectrum[i];
    const size = Math.abs(frequency) * perStep[i] + ROUND;
    if (size < 1) {
      levels[i] = 0;
      continue;
    }
    left = 1;
    const level = size < MAX_LEVEL ? size | 0 : MAX_LEVEL;
    levels[i] = frequency < 0 ? -level : level;
  }
  way.left = left === 1;
}

/** The way's error, squared, and what its bits are worth. */
function worthOf(
  way: Way,
  block: number,
  first: boolean,
  likelyX: number,
  likelyY: number,
  bitWorth: number
): number {
  price.bits = 0;
  codeWay(pricing, way, block, first, likelyX, likelyY);
  finish(way);
  let error = 0;
  for (let i = 0; i < CELLS; i++) {
    const d = wanted[i] - way.light[i];
    error += d * d;
  }
  return error + bitWorth * price.bits;
}

/**
 * The light coded to go on from `before`, or alone; and what its reader will
 * have, to go on from in turn.
 */
export function writeLight(
  light: Uint8Array,
  before: Light | null,
  coarseness: number
): Shot {
  stepsOf(coarseness, steps);
  for (let i = 0; i < CELLS; i++) {
    perStep[i] = 1 / (steps[i] * 2 ** TRANSFORM_BITS);
  }
  const bitWorth = BIT_WORTH * coarseness * coarseness;
  const range = rangeEncoder();
  const coder = writer(range);
  const made = new Uint8Array(AREA);
  let changed = !before;
  for (let block = 0; block < ACROSS * ACROSS; block++) {
    const at = positionOf(block);
    for (let i = 0, from = at; i < CELLS; from += SIDE - BLOCK) {
      for (let n = 0; n < BLOCK; n++) wanted[i++] = light[from++];
    }
    const [likelyX, likelyY] = likelyMotion(block);
    const weigh = (way: Way) =>
      worthOf(way, block, !before, likelyX, likelyY, bitWorth);
    let least = Infinity;
    const compare = () => {
      const worth = weigh(other);
      if (worth < least) {
        least = worth;
        [best, other] = [other, best];
      }
    };
    if (before) {
      other.kind = 'same';
      [other.x, other.y, other.left] = [likelyX, likelyY, false];
      moved(before, at, likelyX, likelyY, other.light);
      compare();
      if (least > bitWorth * GOOD_ENOUGH) {
        other.kind = 'moved';
        [other.x, other.y] = search(before, block, likelyX, likelyY);
        moved(before, at, other.x, other.y, other.light);
        round(other);
        compare();
      }
    }
    if (least > bitWorth * WORTH_STARTING_OVER) {
      other.kind = 'within';
      neighbouring(made, block, other.light);
      round(other);
      compare();
    }
    codeWay(coder, best, block, !before, likelyX, likelyY);
    place(best, block, made);
    if (best.kind !== 'same' || best.x || best.y) changed = true;
  }
  const coded = range.finishPacket();
  const bytes = new Uint8Array(coded.length + 1);
  bytes[0] = coarseness;
  bytes.set(coded, 1);
  return { bytes, light: made, changed };
}
