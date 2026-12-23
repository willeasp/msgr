import { describe, expect, it } from 'vitest';
import {
  costWords,
  doubled,
  fitting,
  layoutFor,
  overWords,
  needsReading,
  waitingWords,
} from './call-words';
import { lasted } from './time';
import type { CallState, Person } from './call';

const person = (here: boolean): Person => ({
  seat: 1,
  userId: 'bob',
  muted: false,
  camera: true,
  here,
});
const state = (changed: Partial<CallState> = {}): CallState => ({
  over: null,
  connected: true,
  people: [],
  ringing: [],
  since: null,
  showing: { muted: false, camera: true },
  ...changed,
});

describe('what a call says it waits for', () => {
  it('is calling until its line is open, then ringing for whoever it rings for', () => {
    expect(waitingWords(null)).toBe('Calling…');
    expect(waitingWords(state({ connected: false }))).toBe('Calling…');
    expect(waitingWords(state({ ringing: ['bob'] }))).toBe('Ringing…');
    expect(waitingWords(state())).toBe('Waiting for others…');
  });

  it('is connecting while nobody has been heard from, and nothing once anyone is', () => {
    const people = [person(false), person(false)];
    expect(waitingWords(state({ people, since: 5 }))).toBe('Connecting…');
    expect(
      waitingWords(state({ people: [...people, person(true)], since: 5 }))
    ).toBeNull();
  });

  it('is reconnecting once a line it had is gone, and nothing when it’s over', () => {
    const lost = state({ connected: false, people: [person(true)], since: 5 });
    expect(waitingWords(lost)).toBe('Reconnecting…');
    expect(waitingWords({ ...lost, over: 'lost' })).toBeNull();
  });
});

describe('what a call says once it’s over', () => {
  it('says why, but not to whoever hung up', () => {
    expect(overWords('left')).toBeNull();
    expect(overWords('unanswered')).toBe('Nobody answered.');
  });

  it('stays until it’s read when something may be done about it', () => {
    expect(needsReading('ended')).toBe(false);
    expect(needsReading('outdated')).toBe(true);
  });
});

it('says how long it has been, hours only once there are any', () => {
  expect(lasted(0)).toBe('0:00');
  expect(lasted(247_900)).toBe('4:07');
  expect(lasted(3_729_000)).toBe('1:02:09');
});

it('says what it costs both ways together', () => {
  expect(costWords({ up: 1210, down: 940 })).toBe('2.1 KB/s');
});

describe('how the others’ pictures are laid out', () => {
  it('gives one person all of it, and more a square of squares', () => {
    expect(layoutFor(1)).toEqual({ across: 1, side: 256 });
    expect(layoutFor(4)).toEqual({ across: 2, side: 128 });
    expect(layoutFor(7)).toEqual({ across: 3, side: 128 });
  });

  it('says what they take at twice the size', () => {
    expect(doubled(1, 9)).toEqual({ width: 512, height: 512 });
    expect(doubled(3, 9)).toEqual({ width: 521, height: 521 });
    expect(doubled(5, 9)).toEqual({ width: 786, height: 521 });
  });

  it('makes them as large as a phone’s screen has room for', () => {
    const tall = { width: 390, height: 520 };
    expect(fitting(1, tall, 9)).toEqual({ across: 1, size: 390 });
    expect(fitting(2, tall, 9)).toEqual({ across: 1, size: 255 });
    expect(fitting(4, tall, 9)).toEqual({ across: 2, size: 190 });
    expect(fitting(3, { width: 700, height: 220 }, 9).across).toBe(3);
  });
});
