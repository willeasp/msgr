import { describe, expect, it } from 'vitest';
import {
  COARSEST,
  FINEST,
  LIGHT_SIDE,
  readLight,
  writeLight,
  type Light,
} from './light.js';
import { MAX_PACKET } from './packet.js';

const AREA = LIGHT_SIDE * LIGHT_SIDE;

function random(seed = 2463534242) {
  return () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 2 ** 32;
  };
}

const lit = (at: (x: number, y: number) => number): Light =>
  Uint8Array.from({ length: AREA }, (_, i) =>
    at(i % LIGHT_SIDE, Math.floor(i / LIGHT_SIDE))
  );

/** A head and shoulders before a wall, `x` and `y` from the middle, with a little noise. */
const someone = (x: number, y: number, noise = random()) =>
  lit((px, py) => {
    const head = ((px - 64 - x) / 24) ** 2 + ((py - 52 - y) / 32) ** 2 < 1;
    const shoulders = py - y > 88 && Math.abs(px - 64 - x) < 50;
    const eyes =
      Math.abs(py - 46 - y) < 3 && Math.abs(Math.abs(px - 64 - x) - 10) < 4;
    const light = eyes ? 30 : head ? 190 : shoulders ? 50 : 110 + px / 4;
    return light + (noise() - 0.5) * 6;
  });

/** How far apart two pictures are, in decibels: 30 is close, 20 is rough. */
const likeness = (a: Light, b: Light) => {
  const error = a.reduce((sum, light, i) => sum + (light - b[i]) ** 2, 0);
  return 10 * Math.log10(255 ** 2 / (error / AREA));
};

const write = (light: Light, before: Light | null, coarseness = 40) =>
  writeLight(light, before, coarseness);

describe("a call's pictures", () => {
  it('are read as exactly the light their writer said they would be', () => {
    let before: Light | null = null;
    const noise = random(7);
    for (let f = 0; f < 12; f++) {
      const seen = someone(f * 3 - 12, Math.round(6 * Math.sin(f)), noise);
      const shot = write(seen, before, 24 + f * 6);
      const light = readLight(shot.bytes, before);
      expect(light.every((level, i) => level === shot.light[i])).toBe(true);
      expect(likeness(light, seen)).toBeGreaterThan(25);
      before = light;
    }
  });

  it('go on from any picture both ends have, not only the last', () => {
    const [one, two, three] = [0, 5, 9].map((x) => someone(x, 0));
    const first = write(one, null).light;
    write(two, first); // never arrived
    const shot = write(three, first);
    expect(readLight(shot.bytes, first)).toEqual(shot.light);
  });

  it('cost little once there is one before, and next to nothing while all is still', () => {
    const noise = random(3);
    const first = write(someone(0, 0, noise), null);
    expect(first.bytes.length).toBeLessThan(700);
    const next = write(someone(2, 1, noise), first.light);
    expect(next.bytes.length).toBeLessThan(first.bytes.length / 3);
    // The same again but for the camera's noise, and then exactly the same.
    const still = write(someone(0, 0, noise), first.light);
    expect(still.changed).toBe(true);
    expect(still.bytes.length).toBeLessThan(30);
    const same = write(still.light, still.light);
    expect(same.changed).toBe(false);
    expect(same.bytes.length).toBeLessThan(5);
    expect(readLight(same.bytes, still.light)).toEqual(still.light);
  });

  it('are closer the finer, and smaller the coarser', () => {
    const seen = someone(0, 0);
    const [fine, coarse] = [FINEST, COARSEST].map((c) => write(seen, null, c));
    expect(likeness(fine.light, seen)).toBeGreaterThan(35);
    expect(fine.bytes.length).toBeGreaterThan(coarse.bytes.length * 2);
  });

  it('fit in a packet at their coarsest, even of leaves in the wind', () => {
    const noise = random(5);
    const leaves = lit(() => 60 + noise() * 130);
    expect(write(leaves, null, COARSEST).bytes.length).toBeLessThan(
      MAX_PACKET * 0.75
    );
  });

  it('can be read from any bytes at all, on from any picture or none', () => {
    const noise = random(11);
    const before = someone(0, 0);
    for (let i = 0; i < 40; i++) {
      const junk = Uint8Array.from({ length: i * 9 }, () => noise() * 256);
      expect(readLight(junk, i % 2 ? before : null)).toHaveLength(AREA);
    }
  });
});
