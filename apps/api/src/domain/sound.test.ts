import {
  decodeSound,
  encodeSound,
  MAX_SOUND_FRAMES,
  maxSoundCodedLength,
} from '@msgr/media';
import { describe, expect, it } from 'vitest';
import { soundBytes } from '../testing/sounds.js';
import { Sound, type SoundBytes } from './sound.js';

const errorFor = (raw: SoundBytes) => {
  const result = Sound.parse(raw);
  return result.ok ? null : result.error.reason;
};

describe('Sound.parse', () => {
  it('accepts a sound of up to a minute, coded as encodeSound codes it', () => {
    for (const seconds of [0.02, 1, 60]) {
      const raw = soundBytes(seconds);
      const result = Sound.parse(raw);
      if (!result.ok) throw new Error(result.error.reason);
      expect(result.value.frames).toBe(raw.frames);
      expect(result.value.coded).toEqual(raw.coded);
    }
  });

  it('refuses a length no sound has', () => {
    const { coded } = soundBytes();
    for (const frames of [0, 1, 2.5, MAX_SOUND_FRAMES + 1]) {
      expect(errorFor({ frames, coded })).toBe(
        'Sound must be up to 60 seconds long'
      );
    }
  });

  it('refuses silence', () => {
    expect(errorFor(soundBytes(1, 0))).toBe('Sound must not be silent');
  });

  it('refuses more bytes than any honest sound of its length, before decoding', () => {
    const bytes = new Uint8Array(maxSoundCodedLength(10) + 3).fill(0x55);
    expect(errorFor({ frames: 10, coded: bytes })).toBe(
      'Sound is too large for its length'
    );
  });

  it('takes only exactly what encodeSound makes of what the bytes decode to', () => {
    const { frames, coded } = soundBytes(1);
    // Trailing bytes decode to the same codes.
    const padded = Uint8Array.from([...coded, 0, 0, 0]);
    expect(errorFor({ frames, coded: padded })).toBe(
      'Sound is not coded as encodeSound codes it'
    );
    // A few bytes can say a long, loud sound.
    const few = Uint8Array.from([0x12, 0xff, 0xee, 0x80, 0x7f, 0x01, 0xfe]);
    const loud = decodeSound(few, MAX_SOUND_FRAMES);
    expect(encodeSound(loud)).not.toEqual(few);
    expect(errorFor({ frames: MAX_SOUND_FRAMES, coded: few })).toBe(
      'Sound is not coded as encodeSound codes it'
    );
  });
});
