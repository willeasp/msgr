import { FRAME_LENGTH, VOICE_FRAMES } from '@msgr/media';
import { describe, expect, it } from 'vitest';
import { createGate } from './call-gate';

const noise = (loudness: number) =>
  Float32Array.from(
    { length: FRAME_LENGTH * VOICE_FRAMES },
    (_, i) => loudness * 1.4 * Math.sin(i * i * 0.37)
  );
/** Whether it heard talk in each of so many moments this loud. */
const listen = (
  talking: ReturnType<typeof createGate>,
  loudness: number,
  moments: number
) => Array.from({ length: moments }, () => talking(noise(loudness)));

describe('hearing whether anyone talks', () => {
  it('hears a voice in a quiet room, from its first moment', () => {
    const talking = createGate();
    listen(talking, 0.001, 10);
    expect(talking(noise(0.05))).toBe(true);
  });

  it('listens on a moment after the last word, then sends nothing', () => {
    const talking = createGate();
    talking(noise(0.05));
    expect(listen(talking, 0, 5)).toEqual([true, true, false, false, false]);
  });

  it('gets used to a fan that starts, and still hears a voice over it', () => {
    const talking = createGate();
    listen(talking, 0.001, 10);
    const minute = listen(talking, 0.02, 500);
    expect(minute[0]).toBe(true);
    expect(minute.at(-1)).toBe(false);
    expect(talking(noise(0.1))).toBe(true);
  });

  it('hears someone soft once the fan has stopped', () => {
    const talking = createGate();
    listen(talking, 0.02, 500);
    listen(talking, 0.001, 5);
    expect(talking(noise(0.01))).toBe(true);
  });

  it('never takes a long word for the room', () => {
    const talking = createGate();
    listen(talking, 0.001, 10);
    // Ten seconds without a breath.
    expect(listen(talking, 0.1, 83).every(Boolean)).toBe(true);
  });
});
