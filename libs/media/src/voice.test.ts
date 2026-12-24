import { describe, expect, it } from 'vitest';
import {
  analyseSound,
  BANDS,
  encodeSound,
  FRAME_LENGTH,
  LOUDEST,
  SOUND_RATE,
  synthesizeSound,
  voiceAnalyser,
  voiceSynthesizer,
} from './sound.js';
import { VOICE_FRAMES, VOICE_SAMPLES } from './packet.js';
import { readVoice, writeVoice } from './voice.js';
import { PACKET_MS } from './packet.js';

/** A voice of a sort: a buzz at a talker's pitch, its loudness and colour always moving. */
const talking = (seconds: number) =>
  Float32Array.from({ length: seconds * SOUND_RATE }, (_, i) => {
    const t = i / SOUND_RATE;
    let sum = 0;
    for (let h = 1; h < 18; h++) {
      const colour = 1 / (1 + ((h - 5 - 3 * Math.sin(t * 9)) / 3) ** 2);
      sum += colour * Math.sin(2 * Math.PI * 130 * h * t);
    }
    return 0.15 * sum * (0.6 + 0.4 * Math.sin(t * 13));
  });

/** The samples as they come from a microphone: a packet's worth at a time. */
const said = (samples: Float32Array) =>
  Array.from({ length: Math.floor(samples.length / VOICE_SAMPLES) }, (_, i) =>
    samples.subarray(i * VOICE_SAMPLES, (i + 1) * VOICE_SAMPLES)
  );

const clipped = (sample: number) => Math.min(1, Math.max(-1, sample));

describe("a call's voice", () => {
  it('comes a packet at a time', () => {
    expect((VOICE_SAMPLES / SOUND_RATE) * 1000).toBe(PACKET_MS);
  });

  it('is heard and played in pieces as it is whole', () => {
    const samples = talking(1.2);
    const { hear } = voiceAnalyser();
    const play = voiceSynthesizer();
    const pieces = said(samples).map((piece) => play(hear(piece)));
    const joined = new Float32Array(
      VOICE_SAMPLES * pieces.length + FRAME_LENGTH
    );
    pieces.forEach((piece, i) => {
      expect(piece).toHaveLength(VOICE_SAMPLES + FRAME_LENGTH);
      piece.forEach((sample, n) => (joined[i * VOICE_SAMPLES + n] += sample));
    });
    // Each laid over the end of the one before, they're the whole, a frame
    // later: nothing starts again where they meet. (The very last frame
    // hasn't its next one yet.)
    const whole = synthesizeSound(analyseSound(samples)).slice(
      0,
      -FRAME_LENGTH
    );
    expect(
      whole.every(
        (sample, i) =>
          Math.abs(sample - clipped(joined[i + FRAME_LENGTH])) < 1e-6
      )
    ).toBe(true);
  });

  it('reads each packet back exactly, without any before it', () => {
    const { hear } = voiceAnalyser();
    const loud = Float32Array.from(
      { length: VOICE_SAMPLES },
      (_, i) => Math.sin(i * i) * 0.99
    );
    for (const piece of [
      ...said(talking(1)),
      loud,
      new Float32Array(VOICE_SAMPLES),
    ]) {
      const codes = hear(piece);
      expect(readVoice(writeVoice(codes))).toEqual(codes);
    }
  });

  it('takes hardly more than a sound, for being in packets', () => {
    const samples = talking(6);
    const { hear } = voiceAnalyser();
    const packets = said(samples).map((piece) => writeVoice(hear(piece)));
    const bytes = packets.reduce((sum, { length }) => sum + length, 0);
    expect(bytes).toBeLessThan(encodeSound(analyseSound(samples)).length * 1.5);
    // This buzz is busier than a person, who takes under 500 a second.
    expect(bytes / 6).toBeLessThan(700);
  });

  it('gives a packet of frames whatever the bytes', () => {
    for (const junk of [
      new Uint8Array(),
      Uint8Array.from({ length: 300 }, (_, i) => (i * 37) & 0xff),
      new Uint8Array(300).fill(255),
    ]) {
      const codes = readVoice(junk);
      expect(codes.loudness).toHaveLength(VOICE_FRAMES * BANDS);
      expect(codes.loudness.every((band) => band <= LOUDEST)).toBe(true);
      expect(codes.levels.every((level) => Math.abs(level) <= 1)).toBe(true);
    }
  });
});
