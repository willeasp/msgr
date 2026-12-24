import { FRAME_LENGTH, NUMBERS, SOUND_RATE, VOICE_SAMPLES } from '@msgr/media';
import { describe, expect, it } from 'vitest';
import { createPlayout } from './call-playout';

const MS = SOUND_RATE / 1000;

/** A packet of `value`, fading in and out over its neighbours as a voice's do. */
const packet = (value = 1) =>
  Float32Array.from({ length: VOICE_SAMPLES + FRAME_LENGTH }, (_, i) => {
    const edge = Math.min(i + 0.5, VOICE_SAMPLES + FRAME_LENGTH - i - 0.5);
    return value * Math.min(1, edge / FRAME_LENGTH);
  });

/**
 * Plays packets that each took so long on their way, in milliseconds (null
 * for one that never came), said one after another from `first`; and gives
 * what was heard, sample by sample.
 */
function heard(took: (number | null)[], first = 0, playout = createPlayout()) {
  const came = took.flatMap((ms, i) =>
    ms === null
      ? []
      : [{ number: (first + i) % NUMBERS, at: i * VOICE_SAMPLES + ms * MS }]
  );
  const out = new Float32Array((took.length + 5) * VOICE_SAMPLES);
  for (let at = 0; at < out.length; at += 16) {
    for (const { number } of came.filter((c) => c.at >= at && c.at < at + 16)) {
      playout.add(number, packet());
    }
    playout.mix(out.subarray(at, at + 16));
  }
  return out;
}

/** How long it's quiet between the first sound and the last, in milliseconds. */
const gaps = (out: Float32Array) => {
  const from = out.indexOf(1);
  const to = out.lastIndexOf(1);
  return out.slice(from, to).filter((v) => v < 0.99).length / MS;
};
const starts = (out: Float32Array) => out.findIndex((v) => v > 0.5) / MS;

const steady = (count: number, ms = 50) =>
  Array.from({ length: count }, () => ms);
/** On time, but for a wobble of up to `most` milliseconds. */
const wobbly = (count: number, most: number) =>
  steady(count).map((ms, i) => ms + ((i * 37) % 11) * (most / 10));

describe("playing a call's voice", () => {
  it('starts at once, held back hardly at all, and joins packets without a seam', () => {
    const out = heard(steady(20));
    expect(starts(out)).toBeLessThan(50 + 45);
    expect(gaps(out)).toBe(0);
    expect(Math.max(...out)).toBeCloseTo(1, 5);
  });

  it('waits longer once packets wobble, and then misses none', () => {
    const playout = createPlayout();
    // It learns from these how late they come.
    heard(wobbly(24, 100), 0, playout);
    const out = heard(wobbly(24, 100), 29, playout);
    expect(gaps(out)).toBe(0);
    expect(starts(out)).toBeLessThan(50 + 100 + 45);
  });

  it('comes closer again in a pause, once they no longer do', () => {
    const playout = createPlayout();
    heard(wobbly(20, 300), 0, playout);
    heard(steady(90), 25, playout);
    const out = heard(steady(5), 120, playout);
    expect(starts(out)).toBeLessThan(50 + 45);
  });

  it('loses only what never came', () => {
    const took: (number | null)[] = steady(20);
    took[7] = null;
    const out = heard(took);
    expect(gaps(out)).toBeGreaterThan(80);
    expect(gaps(out)).toBeLessThan(150);
  });

  it('gives no more than it must to one far too late', () => {
    const took = steady(40);
    took[10] = 2000;
    const out = heard(took);
    // It's never played, and the rest are never held back for it for long.
    expect(gaps(out)).toBeLessThan(120 + 450 + 40);
    expect(
      out.slice(35 * VOICE_SAMPLES, 40 * VOICE_SAMPLES).every((v) => v > 0.99)
    ).toBe(true);
  });

  it('keeps up as numbers go round, through any pause', () => {
    const playout = createPlayout();
    heard(steady(10), NUMBERS - 5, playout);
    // Fifteen seconds and eighty of nothing, a round being thirty.
    for (const quiet of [120, 700]) {
      playout.mix(new Float32Array(quiet * VOICE_SAMPLES));
      const passed = quiet + 15;
      const out = heard(steady(10), NUMBERS - 5 + passed, playout);
      expect(starts(out)).toBeLessThan(50 + 45);
      expect(gaps(out)).toBe(0);
      playout.mix(
        new Float32Array((NUMBERS * 4 - passed - 15) * VOICE_SAMPLES)
      );
      heard(steady(10), NUMBERS - 5, playout);
    }
  });

  it('is right again at once after our own sound stood still, or theirs', () => {
    const playout = createPlayout();
    heard(steady(20), 0, playout);
    // Twenty-five on by our clock, fifty by theirs: they seem early now.
    const ours = heard(steady(20), 50, playout);
    expect(starts(ours)).toBeLessThan(50 + 45);
    expect(gaps(ours)).toBe(0);
    // Twenty-five on again, but none by theirs: they seem late.
    const theirs = heard(steady(20), 70, playout);
    expect(starts(theirs)).toBeLessThan(3 * 120 + 50 + 45);
    expect(gaps(theirs)).toBe(0);
  });
});
