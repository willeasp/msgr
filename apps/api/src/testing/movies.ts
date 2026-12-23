import { byteLength, encodeMovie, frameOf, setPixel } from '@msgr/media';
import { Movie, type MovieBytes } from '../domain/movie.js';

/**
 * A movie as a browser makes it: `width`×`height`, `frames` long, each frame
 * inked at (frame + `ink`, 0), a dot walking right.
 */
export function movieBytes(
  width = 13,
  height = 7,
  frames = 3,
  ink = 0
): MovieBytes {
  const movie = {
    width,
    height,
    count: frames,
    bytes: new Uint8Array(byteLength(width, height) * frames),
  };
  for (let f = 0; f < frames; f++) {
    setPixel(frameOf(movie, f), f + ink, 0, true);
  }
  return { width, height, frames, coded: encodeMovie(movie) };
}

/** The same movie, parsed as the server keeps it. */
export function exampleMovie(...args: Parameters<typeof movieBytes>) {
  const parsed = Movie.parse(movieBytes(...args));
  if (!parsed.ok) throw new Error(parsed.error.reason);
  return parsed.value;
}
