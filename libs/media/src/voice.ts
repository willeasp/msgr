import {
  EVEN,
  learnedOdds,
  packetDecoder,
  rangeEncoder,
  type RangeDecoder,
  type RangeEncoder,
} from './range-coder.js';
import { VOICE_ODDS } from './learned.js';
import {
  BAND_EDGES,
  BANDS,
  FRAME_LENGTH,
  LOUDEST,
  type SoundCodes,
} from './sound.js';

/*
 * A call's voice is squashed as a sound is (sound.ts), and sounds the same,
 * but coded for the air: each packet's few frames on their own, from odds
 * learned beforehand (learned.ts), so a packet that never comes costs only
 * itself. That takes about 5% more than going on from the packets before.
 */

/** Frames in a packet: 120 ms, so about 8 go a second, as movies step. */
export const VOICE_FRAMES = 6;

/*
 * A loudness is foretold from the band below it, and once there's a frame
 * before, from that too; a level from how big the one below it is, and the
 * same one a frame before. Levels are -1, 0 or 1.
 */

/** Whether a loudness is further from the one foretold, up to 7 steps and then on; and which way. */
const FURTHER = 8;
const DISTANCE = FURTHER + 1;
/** Two sets of those for each band: a packet's first frame has none before it. */
const LEVEL = BANDS * DISTANCE * 2;
export const VOICE_CONTEXTS = LEVEL + BANDS * 4;

/** A packet's odds hardly leave the ones they started from: they were learned from far more. */
const STIFFNESS = 7;

/** What a packet's first frame starts from: speech is about this loud in its lowest band. */
const USUAL = 16;

/** Exported for scripts/learn.ts, which counts what each context sees. */
export const voiceOdds = learnedOdds(VOICE_ODDS, STIFFNESS);

/** The bit coded, for a writer; the bit read, for a reader, whatever it's given. */
type Bit = (context: number, bit: number) => number;

/**
 * Goes through a packet's frames bit by bit, so that how they're laid out is
 * written once: a writer's bits are what the frames say, and a reader's are
 * put in them.
 */
function codeFrames(
  bit: Bit,
  even: (bit: number) => number,
  { loudness, levels }: SoundCodes
) {
  const size = (at: number) => Math.abs(levels[at]);
  for (let f = 0; f < VOICE_FRAMES; f++) {
    for (let b = 0; b < BANDS; b++) {
      const at = f * BANDS + b;
      const below = b ? loudness[at - 1] : USUAL;
      const before = f ? loudness[at - BANDS] : below;
      const told = b ? (before + below + 1) >> 1 : before;
      const context = (f ? BANDS + b : b) * DISTANCE;
      const said = loudness[at] - told;
      let distance = 0;
      while (
        distance < LOUDEST &&
        bit(
          context + Math.min(distance, FURTHER - 1),
          Math.abs(said) > distance ? 1 : 0
        )
      ) {
        distance++;
      }
      const louder = distance && bit(context + FURTHER, said < 0 ? 0 : 1);
      const band = Math.min(
        LOUDEST,
        Math.max(0, told + (louder ? distance : -distance))
      );
      loudness[at] = band;
      if (!band) continue;
      const first = f * FRAME_LENGTH + BAND_EDGES[b];
      const last = f * FRAME_LENGTH + BAND_EDGES[b + 1];
      for (let k = first; k < last; k++) {
        const near =
          (k > first ? size(k - 1) : 0) + (f ? size(k - FRAME_LENGTH) * 2 : 0);
        levels[k] = !bit(LEVEL + b * 4 + near, size(k))
          ? 0
          : even(levels[k] < 0 ? 1 : 0)
          ? -1
          : 1;
      }
    }
  }
}

/** A packet's frames, `VOICE_FRAMES` of them, coded. */
export function writeVoice(codes: SoundCodes): Uint8Array<ArrayBuffer> {
  const range: RangeEncoder = rangeEncoder();
  voiceOdds.reset();
  codeFrames(
    (context, bit) => {
      range.code(voiceOdds, context, bit);
      return bit;
    },
    (bit) => {
      range.code(EVEN, 0, bit);
      return bit;
    },
    codes
  );
  return range.finishPacket();
}

/** The frames in a packet: `VOICE_FRAMES` of them, whatever the bytes. */
export function readVoice(coded: Uint8Array): SoundCodes {
  const range: RangeDecoder = packetDecoder(coded);
  const codes: SoundCodes = {
    frames: VOICE_FRAMES,
    loudness: new Uint8Array(VOICE_FRAMES * BANDS),
    levels: new Int16Array(VOICE_FRAMES * FRAME_LENGTH),
  };
  voiceOdds.reset();
  codeFrames(
    (context) => range.code(voiceOdds, context),
    () => range.code(EVEN, 0),
    codes
  );
  return codes;
}
