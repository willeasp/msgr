/**
 * Learns the odds a call's packets start from (src/learned.ts), by coding
 * samples of people on camera and talking, and counting what each context
 * sees. Run it after changing how light.ts or voice.ts lay out what they
 * code, several times over: each run codes with what the one before learned,
 * and chooses a little better.
 *
 *   npx tsx libs/media/scripts/learn.ts <file>…
 *
 * where each file is a video's frames, 128 × 128 grey bytes each, 8 a second:
 *
 *   ffmpeg -i in.mp4 -vf "scale=128:128:force_original_aspect_ratio=increase,crop=128:128,fps=25/3,format=gray" -f rawvideo out.gray
 *
 * or speech, 8,000 floats a second:
 *
 *   ffmpeg -i in.wav -af highpass=f=90 -ar 8000 -ac 1 -f f32le out.f32
 */
import { readFileSync, writeFileSync } from 'node:fs';
import {
  LIGHT_SIDE,
  PICTURE_CONTEXTS,
  pictureOdds,
  writeLight,
  type Light,
} from '../src/light.js';
import { FRAME_LENGTH, voiceAnalyser, type SoundCodes } from '../src/sound.js';
import {
  VOICE_CONTEXTS,
  VOICE_FRAMES,
  voiceOdds,
  writeVoice,
} from '../src/voice.js';

/** What a call usually spends, and a little to either side. */
const COARSENESSES = [32, 44, 60];
/** One picture in this many is coded alone, as a call's first is. */
const ALONE = 40;
/** Below this, in every band, there's nobody talking, and nothing is sent. */
const QUIET = 18;

/** Counts what each of the odds' contexts sees, and still lets them learn. */
function counting(odds: typeof pictureOdds, contexts: number) {
  const seen = Array.from({ length: contexts }, () => [1, 1]);
  const { saw } = odds;
  odds.saw = (context, bit) => {
    seen[context][bit]++;
    saw(context, bit);
  };
  return () =>
    seen.map(([zeros, ones]) =>
      Math.min(255, Math.floor((256 * ones) / (zeros + ones)))
    );
}

const learnedPictures = counting(pictureOdds, PICTURE_CONTEXTS);
const learnedVoices = counting(voiceOdds, VOICE_CONTEXTS);
const spent = { pictures: [0, 0], voices: [0, 0] };

function watch(video: Uint8Array) {
  const area = LIGHT_SIDE * LIGHT_SIDE;
  for (const coarseness of COARSENESSES) {
    let before: Light | null = null;
    for (let f = 0; (f + 1) * area <= video.length; f++) {
      if (f % ALONE === 0) before = null;
      const shot = writeLight(
        video.subarray(f * area, (f + 1) * area),
        before,
        coarseness
      );
      spent.pictures[0] += shot?.bytes.length ?? 0;
      spent.pictures[1]++;
      before = shot?.light ?? before;
    }
  }
}

function listen(speech: Float32Array) {
  const analyse = voiceAnalyser();
  const packet = VOICE_FRAMES * FRAME_LENGTH;
  for (let at = 0; at + packet <= speech.length; at += packet) {
    const codes: SoundCodes = analyse(speech.subarray(at, at + packet));
    if (codes.loudness.every((band) => band < QUIET)) continue;
    spent.voices[0] += writeVoice(codes).length;
    spent.voices[1]++;
  }
}

for (const file of process.argv.slice(2)) {
  const bytes = Uint8Array.from(readFileSync(file));
  if (file.endsWith('.f32')) listen(new Float32Array(bytes.buffer));
  else watch(bytes);
}

const table = (name: string, odds: number[]) =>
  `export const ${name} = Uint8Array.of(\n${odds
    .map((of256) => `  ${of256},`)
    .join('\n')}\n);\n`;
writeFileSync(
  new URL('../src/learned.ts', import.meta.url),
  `/*
 * Made by scripts/learn.ts; never edit it. The odds a call's packets start
 * from: each context's chance of a 1, out of 256. They're part of what the
 * bytes mean, so both ends of a call must have the same ones.
 */

// prettier-ignore
${table('PICTURE_ODDS', learnedPictures())}
// prettier-ignore
${table('VOICE_ODDS', learnedVoices())}`
);
for (const [what, [bytes, count]] of Object.entries(spent)) {
  if (count) console.log(`${what}: ${(bytes / count).toFixed(1)} bytes each`);
}
