import {
  decodeSound,
  encodeSound,
  isSilent,
  isValidFrameCount,
  LONGEST_SOUND,
  MAX_SOUND_FRAMES,
  maxSoundCodedLength,
} from '@msgr/media';
import type { Brand } from './brand.js';
import { invalidInput, type InvalidInput } from './errors.js';
import { err, ok, type Result } from './result.js';

/** What's known of a kept sound without its bytes, which are fetched on their own. */
export interface SoundLength {
  readonly frames: number;
}

/**
 * A squashed sound, up to a minute long, coded exactly as `encodeSound`
 * codes it: `frames` frames of 20 ms, which play `(frames - 1) × 160`
 * samples at 8,000 a second. Never silent. Its length and codes were
 * checked against each other once, here.
 */
export type Sound = Brand<
  SoundLength & { readonly coded: Uint8Array<ArrayBuffer> },
  'Sound'
>;

const fail = (reason: string) => err(invalidInput('sound', reason));

/** A sound as it goes up on its own (ADR 0018): its codes from `encodeSound`. */
export interface SoundBytes extends SoundLength {
  readonly coded: Uint8Array;
}

export const Sound = {
  /** The most the longest sound's bytes may be: more is never one. */
  MAX_BYTES: maxSoundCodedLength(MAX_SOUND_FRAMES),

  parse(raw: SoundBytes): Result<Sound, InvalidInput> {
    const { frames, coded } = raw;
    if (!isValidFrameCount(frames)) {
      return fail(`Sound must be up to ${LONGEST_SOUND} seconds long`);
    }
    // Refuse more than any honest sound before decoding a byte. Decoding
    // does a fixed amount of work for the length, whatever the bytes say.
    if (coded.length > maxSoundCodedLength(frames)) {
      return fail('Sound is too large for its length');
    }
    const codes = decodeSound(coded, frames);
    // As for movies: any bytes decode to some sound, so only exactly what
    // encodeSound makes of the codes is taken.
    const kept = encodeSound(codes);
    if (!sameBytes(kept, coded)) {
      return fail('Sound is not coded as encodeSound codes it');
    }
    if (isSilent(codes)) return fail('Sound must not be silent');
    return ok({ frames, coded: kept } as Sound);
  },
};

const sameBytes = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, i) => byte === b[i]);
