import {
  byteLength,
  decodeMovie,
  encodeMovie,
  frameOf,
  setPixel,
  type Frames,
} from '@msgr/media';
import { describe, expect, it } from 'vitest';
import { Movie, type MovieBytes } from './movie.js';

/** `count` frames, each inked at (frame, 0): a dot walking right. */
const walking = (width: number, height: number, count: number): Frames => {
  const movie = {
    width,
    height,
    count,
    bytes: new Uint8Array(byteLength(width, height) * count),
  };
  for (let f = 0; f < count; f++) setPixel(frameOf(movie, f), f, 0, true);
  return movie;
};
const wire = (movie: Frames): MovieBytes => ({
  width: movie.width,
  height: movie.height,
  frames: movie.count,
  coded: encodeMovie(movie),
});
const errorFor = (raw: MovieBytes) => {
  const result = Movie.parse(raw);
  return result.ok ? null : result.error.reason;
};

describe('Movie.parse', () => {
  it('accepts a movie of any shape up to 320 a side and 48 frames, coded as encodeMovie codes it', () => {
    const frames = walking(13, 320, 48);
    const result = Movie.parse(wire(frames));
    if (!result.ok) throw new Error(result.error.reason);
    expect(result.value).toMatchObject({ width: 13, height: 320, frames: 48 });
    expect(result.value.coded).toEqual(encodeMovie(frames));
    expect(decodeMovie(result.value.coded, 13, 320, 48)).toEqual(frames);
  });

  it('accepts honest noise at any size, however poorly it codes', () => {
    // A busy clip costs a little over a bit a pixel while its odds are learned.
    for (const [width, height] of [
      [64, 64],
      [96, 96],
      [320, 320],
    ] as const) {
      let seed = 2463534242;
      const bytes = Uint8Array.from(
        { length: byteLength(width, height) * 48 },
        () => {
          seed ^= seed << 13;
          seed ^= seed >>> 17;
          seed ^= seed << 5;
          return seed & 0xff;
        }
      );
      const noise = { width, height, count: 48, bytes };
      expect(errorFor(wire(noise))).toBeNull();
    }
  });

  it('refuses bytes that are not exactly how encodeMovie codes their frames', () => {
    const frames = walking(13, 7, 3);
    const honest = encodeMovie(frames);
    const few = Uint8Array.of(0x12, 0x34, 0x56);
    // Anything after the end, or a few bytes that decode to a busy movie
    // far bigger than they are, would otherwise be stored as the server's
    // own, larger coding.
    for (const coded of [
      Uint8Array.from([...honest, 1, 2, 3]),
      honest.subarray(0, honest.length - 1),
      few,
    ]) {
      expect(errorFor({ width: 13, height: 7, frames: 3, coded })).toBe(
        'Movie is not coded as encodeMovie codes it'
      );
    }
    expect(errorFor({ width: 320, height: 320, frames: 48, coded: few })).toBe(
      'Movie is not coded as encodeMovie codes it'
    );
  });

  it('rejects sides outside 1 to 320, before decoding anything', () => {
    for (const [width, height] of [
      [0, 10],
      [321, 10],
      [10, 1.5],
    ] as const) {
      expect(
        errorFor({ width, height, frames: 1, coded: new Uint8Array() })
      ).toBe('Movie must be 1 to 320 pixels a side');
    }
  });

  it('rejects fewer than 1 frame or more than 48', () => {
    for (const frames of [0, 49, 2.5]) {
      expect(
        errorFor({ width: 8, height: 8, frames, coded: new Uint8Array() })
      ).toBe('Movie must have 1 to 48 frames');
    }
  });

  it('rejects a payload longer than any honest movie, before decoding it', () => {
    expect(
      errorFor({
        width: 8,
        height: 8,
        frames: 2,
        coded: new Uint8Array(100_000),
      })
    ).toBe('Movie is too large for its size');
  });

  it('rejects a movie with no ink in any frame, ink past the right edge included', () => {
    const blank = { width: 9, height: 2, count: 3, bytes: new Uint8Array(12) };
    expect(errorFor(wire(blank))).toBe('Movie must not be blank');
    const edge = { width: 1, height: 1, count: 1, bytes: Uint8Array.of(0x01) };
    expect(errorFor(wire(edge))).toBe('Movie must not be blank');
  });

  it('names the movie as the field at fault', () => {
    expect(
      Movie.parse({
        width: 0,
        height: 0,
        frames: 1,
        coded: new Uint8Array(),
      })
    ).toMatchObject({
      ok: false,
      error: { field: 'movie' },
    });
  });
});
