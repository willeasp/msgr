import { PACKET_MS } from '@msgr/media';
import { describe, expect, it } from 'vitest';
import { createPace } from './call-pace';

/** Moments of pictures that take `size` bytes at a coarseness, on a way that is as it's said. */
function run(
  pace: ReturnType<typeof createPace>,
  size: (coarseness: number) => number,
  { seconds = 20, late = 0, lost = 0, people = 1, from = 0 } = {}
) {
  let bytes = 0;
  let coarsest = 0;
  let finest = Infinity;
  const moments = (seconds * 1000) / PACKET_MS;
  for (let i = 0; i < moments; i++) {
    pace.feel(late, lost, people, from + i * PACKET_MS);
    const coarseness = pace.next();
    if (coarseness === null) continue;
    const it = size(coarseness);
    pace.spent(it);
    bytes += it;
    coarsest = Math.max(coarsest, coarseness);
    finest = Math.min(finest, coarseness);
  }
  return { rate: bytes / seconds, coarsest, finest };
}
/** Someone moving: twice as coarse takes half as much. */
const moving = (coarseness: number) => 12_000 / coarseness;

describe("a call's pace", () => {
  it('spends what it may on someone moving, and hardly more', () => {
    const { rate } = run(createPace(), moving);
    expect(rate).toBeGreaterThan(1000);
    expect(rate).toBeLessThan(1500);
  });

  it('makes pictures finer once little moves, but no finer than shows', () => {
    const pace = createPace();
    const { finest, rate } = run(pace, () => 20);
    expect(finest).toBe(34);
    expect(rate).toBeLessThan(200);
  });

  it('pays for one large picture before the next', () => {
    const pace = createPace();
    pace.next();
    pace.spent(1100);
    let waited = 0;
    while (pace.next() === null) waited++;
    expect(waited).toBeGreaterThan(0);
    expect(waited).toBeLessThan(5);
  });

  it('takes less when packets wait in line, and more again once they don’t', () => {
    const pace = createPace();
    const slow = run(pace, moving, { seconds: 10, late: 800 });
    expect(pace.rate()).toBe(300);
    expect(slow.rate).toBeLessThan(900);
    run(pace, moving, { seconds: 60, from: 10_000 });
    expect(pace.rate()).toBe(1350);
  });

  it('isn’t shaken by bad air, only by a way that loses most of it', () => {
    const pace = createPace();
    run(pace, moving, { lost: 0.15 });
    expect(pace.rate()).toBe(1350);
    run(pace, moving, { lost: 0.4, from: 20_000 });
    expect(pace.rate()).toBe(300);
  });

  it('shares what it may take among those it goes to', () => {
    const pace = createPace();
    run(pace, moving, { people: 4 });
    expect(pace.rate()).toBe(1350 / 2);
  });
});
