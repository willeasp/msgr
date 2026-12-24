import { describe, expect, it } from 'vitest';
import {
  canCallAgain,
  costWords,
  doubled,
  fitting,
  isRinging,
  layoutFor,
  needsReading,
  overWords,
  waitingWords,
} from './call-words';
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

describe('a call that rings', () => {
  it('does for as long as nobody is there to talk to', () => {
    const ringing = ['bob'];
    expect(isRinging(state({ ringing }))).toBe(true);
    expect(isRinging(state())).toBe(false);
    expect(isRinging(state({ ringing, people: [person(false)] }))).toBe(false);
    // Someone answered and left again; the rest of the group may still.
    expect(isRinging(state({ ringing, since: 5 }))).toBe(true);
    expect(isRinging(state({ ringing, connected: false }))).toBe(false);
    expect(isRinging(state({ ringing, over: 'ended' }))).toBe(false);
  });
});

describe('what a call says once it’s over', () => {
  it('says why', () => {
    expect(overWords('unanswered')).toBe('Nobody answered.');
  });

  it('may be made again when that may help', () => {
    expect(canCallAgain('lost')).toBe(true);
    expect(canCallAgain('declined')).toBe(false);
  });

  it('stays until it’s read when something may be done about it', () => {
    expect(needsReading('ended')).toBe(false);
    expect(needsReading('outdated')).toBe(true);
  });
});

it('says what it costs both ways together', () => {
  expect(costWords({ up: 1210, down: 940 })).toBe('2.1 KB/s');
});

describe('how the others’ pictures are laid out', () => {
  it('gives one person all of it, and more a square of squares', () => {
    expect(layoutFor(1, false)).toEqual({ across: 1, size: 256, dots: 256 });
    expect(layoutFor(4, false)).toEqual({ across: 2, size: 128, dots: 128 });
    expect(layoutFor(7, false)).toEqual({ across: 3, size: 128, dots: 128 });
  });

  it('is twice as large zoomed, its dots no larger than they need be', () => {
    expect(layoutFor(1, true)).toEqual({ across: 1, size: 512, dots: 256 });
    expect(layoutFor(4, true)).toEqual({ across: 2, size: 256, dots: 256 });
  });

  it('says what they take at twice the size', () => {
    expect(doubled(1, 9)).toEqual({ width: 512, height: 512 });
    expect(doubled(3, 9)).toEqual({ width: 521, height: 521 });
    expect(doubled(5, 9)).toEqual({ width: 786, height: 521 });
  });

  it('makes them as large as a phone’s screen has room for, in whole screen pixels if they nearly fill it', () => {
    const tall = { width: 390, height: 520 };
    const on = (people: number, room = tall) => fitting(people, room, 9, 3);
    expect(on(1)).toEqual({ across: 1, size: 390, dots: 256 });
    expect(on(1, { width: 360, height: 520 }).size).toBeCloseTo((256 * 4) / 3);
    expect(on(2)).toEqual({ across: 1, size: 255, dots: 256 });
    expect(on(4)).toEqual({ across: 2, size: 190, dots: 256 });
    expect(on(3, { width: 700, height: 220 }).across).toBe(3);
  });
});
