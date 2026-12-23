import { getPixel, LIGHT_SIDE, type Bits, type Light } from '@msgr/media';
import { describe, expect, it } from 'vitest';
import { createInker } from './call-ink';

const draw = (at: (x: number, y: number) => number): Light =>
  Uint8Array.from({ length: LIGHT_SIDE * LIGHT_SIDE }, (_, i) =>
    at(i % LIGHT_SIDE, Math.floor(i / LIGHT_SIDE))
  );
/** The share of ink in a part of it, each side from 0 to 1. */
function ink(bits: Bits, [x0, y0, x1, y1]: number[]) {
  const { width } = bits;
  let black = 0;
  let all = 0;
  for (let y = Math.floor(y0 * width); y < y1 * width; y++) {
    for (let x = Math.floor(x0 * width); x < x1 * width; x++) {
      all++;
      if (getPixel(bits, x, y)) black++;
    }
  }
  return black / all;
}
const flips = (a: Uint8Array, b: Uint8Array) =>
  a.reduce((sum, byte, i) => sum + (byte === b[i] ? 0 : 1), 0) / a.length;

describe.each([1, 2] as const)(
  'a call’s light made ink, %i to one',
  (scale) => {
    it('is as large as asked, dark where it’s dark and white where it’s light', () => {
      const bits = createInker(scale)(draw((x) => (x < 64 ? 40 : 210)));
      expect([bits.width, bits.height]).toEqual([128 * scale, 128 * scale]);
      expect(ink(bits, [0, 0, 0.45, 1])).toBeGreaterThan(0.95);
      expect(ink(bits, [0.55, 0, 1, 1])).toBeLessThan(0.05);
    });

    it('dithers what is between', () => {
      const bits = createInker(scale)(draw((x) => 40 + x * 1.4));
      const dark = ink(bits, [0.1, 0, 0.2, 1]);
      const middle = ink(bits, [0.45, 0, 0.55, 1]);
      const light = ink(bits, [0.8, 0, 0.9, 1]);
      expect(dark).toBeGreaterThan(0.75);
      expect(middle).toBeGreaterThan(0.35);
      expect(middle).toBeLessThan(0.65);
      expect(light).toBeLessThan(0.25);
    });

    it('keeps every dot where nothing moves, though the light wavers', () => {
      const make = createInker(scale);
      const room = (by: number) => draw((x, y) => 60 + x + ((x * y + by) % 3));
      make(room(0));
      const before = make(room(1)).bytes.slice();
      expect(flips(before, make(room(2)).bytes)).toBeLessThan(0.01);
    });

    it('shows a lens cap as dark, not as noise made large', () => {
      const bits = createInker(scale)(
        draw((x, y) => 8 + ((x * 7 + y * 3) % 5))
      );
      expect(ink(bits, [0, 0, 1, 1])).toBeGreaterThan(0.9);
    });
  }
);
