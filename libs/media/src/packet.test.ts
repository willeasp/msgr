import { describe, expect, it } from 'vitest';
import { readLight } from './light.js';
import {
  CALL_VERSION,
  MAX_PACKET,
  packed,
  PACKET_MS,
  past,
  unpacked,
  VOICE_SAMPLES,
  type Packet,
} from './packet.js';
import { SOUND_RATE } from './sound.js';
import { readVoice } from './voice.js';

const bytes = (length: number, value = 7) => new Uint8Array(length).fill(value);
const nothing: Packet = {
  number: 9,
  heard: null,
  voice: null,
  earlier: null,
  picture: null,
};

describe('a packet', () => {
  it('holds what is said in its moment', () => {
    expect((VOICE_SAMPLES / SOUND_RATE) * 1000).toBe(PACKET_MS);
  });

  it('comes apart as it was put together, whatever it leaves out', () => {
    const heard = { newest: 250, read: 0b10110111 };
    for (const voice of [null, bytes(56, 1), bytes(200, 2)]) {
      for (const earlier of [null, bytes(60, 3)]) {
        for (const picture of [
          null,
          { from: null, coded: bytes(700, 4) },
          { from: 255, coded: bytes(3, 5) },
        ]) {
          for (const told of [null, heard]) {
            const packet = { number: 0, heard: told, voice, earlier, picture };
            expect(unpacked(packed(packet))).toEqual(packet);
          }
        }
      }
    }
  });

  it('costs four bytes, and one more for each part but the last', () => {
    const heard = { newest: 1, read: 255 };
    expect(packed({ ...nothing, heard })).toHaveLength(4);
    expect(packed({ ...nothing, heard, voice: bytes(56) })).toHaveLength(60);
    expect(
      packed({
        ...nothing,
        heard,
        voice: bytes(56),
        picture: { from: 8, coded: bytes(100) },
      })
    ).toHaveLength(4 + 1 + 56 + 1 + 100);
  });

  it('is nothing at all when it was cut short, runs on, or says what none does', () => {
    const whole = packed({
      ...nothing,
      heard: { newest: 1, read: 2 },
      voice: bytes(5),
      picture: { from: 3, coded: bytes(5) },
    });
    // Cut anywhere before the last part, which alone has no length.
    for (let length = 0; length <= whole.length - 5; length++) {
      expect(unpacked(whole.subarray(0, length))).toBeNull();
    }
    expect(unpacked(Uint8Array.of(0, 0, 1))).toBeNull(); // more than it says
    expect(unpacked(Uint8Array.of(0, 32))).toBeNull(); // no such part
    expect(unpacked(Uint8Array.of(0, 16, 1))).toBeNull(); // from, but no picture
    expect(unpacked(Uint8Array.of(0, 2))).toBeNull(); // an empty voice
    const long = bytes(MAX_PACKET + 1, 0).fill(2, 1, 2);
    expect(unpacked(long)).toBeNull();
    expect(unpacked(long.subarray(1).fill(2, 1, 2))).not.toBeNull();
  });

  it('is numbered round and round, and told apart the shorter way', () => {
    expect(past(5, 3)).toBe(2);
    expect(past(3, 5)).toBe(-2);
    expect(past(2, 250)).toBe(8);
    expect(past(250, 2)).toBe(-8);
    expect(past(7, 7)).toBe(0);
  });
});

describe('CALL_VERSION', () => {
  /** The same junk every time, which reads as something all the same. */
  const junk = (length: number, seed: number) =>
    Uint8Array.from({ length }, (_, i) => (i * i * 31 + i * 17 + seed) >> 3);
  const checksum = (values: ArrayLike<number>) =>
    Array.prototype.reduce.call(
      values,
      (sum: unknown, value: unknown) =>
        ((sum as number) * 31 + (value as number) + 7) % 1000003,
      7
    );

  it('changes whenever what the bytes mean does: raise it, then change these', () => {
    const alone = readLight(junk(900, 40), null);
    const on = readLight(junk(500, 52 * 8), alone);
    const { loudness, levels } = readVoice(junk(90, 3));
    expect([
      CALL_VERSION,
      checksum(alone),
      checksum(on),
      checksum(loudness),
      checksum(levels),
    ]).toEqual([1, 415428, 989363, 98214, 885873]);
  });
});
