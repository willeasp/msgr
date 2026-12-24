import { describe, expect, it } from 'vitest';
import { createResampler } from './resample';

const tone = (hertz: number, rate: number, seconds = 0.5) =>
  Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) =>
    Math.sin((2 * Math.PI * hertz * i) / rate)
  );

/** All of `samples`, `size` at a time, as an audio thread hands them over. */
function resampled(
  samples: Float32Array,
  from: number,
  to: number,
  size = 128
) {
  const resampler = createResampler(from, to);
  const out = new Float32Array(Math.ceil((samples.length * to) / from) + 64);
  let at = 0;
  for (let i = 0; i < samples.length; i += size) {
    resampler.put(samples.subarray(i, i + size));
    at = resampler.take(out, at);
  }
  return out.subarray(0, at);
}

const loudness = (samples: Float32Array) =>
  Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);

/** The middle, away from where a sound starts and ends. */
const middle = (samples: Float32Array) =>
  samples.slice(samples.length / 4, (samples.length * 3) / 4);

describe('resampling', () => {
  it.each([
    [48000, 8000],
    [44100, 8000],
    [8000, 48000],
    [8000, 44100],
    [16000, 8000],
    [8000, 8000],
  ])('keeps a voice as it is, %i to %i', (from, to) => {
    const out = resampled(tone(700, from), from, to);
    // All but the last few, which wait for what comes after them.
    expect(to / 2 - out.length).toBeLessThan(to / 600);
    expect(out.length).toBeLessThanOrEqual(to / 2);
    const wanted = tone(700, to);
    const error = middle(out).map(
      (v, i) => v - (wanted[Math.floor(out.length / 4) + i] ?? 0)
    );
    expect(loudness(error)).toBeLessThan(0.02);
  });

  it('leaves out what 8,000 samples a second can’t carry', () => {
    const hiss = resampled(tone(6500, 48000), 48000, 8000);
    expect(loudness(middle(hiss))).toBeLessThan(0.01);
  });

  it('gives the same however it’s handed the samples', () => {
    const samples = tone(440, 44100, 0.1);
    const whole = resampled(samples, 44100, 8000, 1024);
    const pieces = resampled(samples, 44100, 8000, 37);
    expect(pieces).toEqual(whole);
  });
});
