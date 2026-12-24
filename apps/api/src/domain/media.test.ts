import { describe, expect, it } from 'vitest';
import { zlibPictureCodec } from '../infrastructure/zlib-picture-codec.js';
import { examplePicture } from '../testing/pictures.js';
import { movieUpload, pictureUpload, soundUpload } from '../testing/uploads.js';
import { Movie } from './movie.js';
import { ok } from './result.js';
import { isMediaPart, Media, type MediaSize } from './media.js';
import { MAX_UPLOAD_BYTES } from './upload.js';

describe('Media.parse', () => {
  it('is the picture, movie or sound its bytes are, with its size', () => {
    for (const [{ raw, bytes }, kept] of [
      // The server's own compression, not the sender's.
      [pictureUpload(), examplePicture().deflated],
      [movieUpload(), movieUpload().bytes],
      [soundUpload(), soundUpload().bytes],
    ] as const) {
      expect(Media.parse(raw, bytes, zlibPictureCodec)).toEqual(
        ok({ size: raw, bytes: kept })
      );
    }
  });

  it('is refused as its part', () => {
    const picture = pictureUpload(13, 7).bytes;
    const movie = movieUpload(13, 7, 3).bytes;
    const cases: [MediaSize, Uint8Array, string][] = [
      // Bytes of another size.
      [{ part: 'picture', width: 7, height: 7 }, picture, 'picture'],
      [{ part: 'movie', width: 13, height: 7, frames: 49 }, movie, 'movie'],
      [
        { part: 'movie', width: 13, height: 7, frames: 3 },
        movie.slice(1),
        'movie',
      ],
      [{ part: 'sound', frames: 26 }, new Uint8Array(), 'sound'],
      // Another part's bytes.
      [{ part: 'sound', frames: 26 }, movie, 'sound'],
    ];

    for (const [raw, bytes, field] of cases) {
      expect(Media.parse(raw, bytes, zlibPictureCodec)).toMatchObject({
        ok: false,
        error: { type: 'InvalidInput', field },
      });
    }
  });

  it('is at most as big as the largest movie', () => {
    expect(MAX_UPLOAD_BYTES).toBe(Movie.MAX_BYTES);
  });
});

describe('isMediaPart', () => {
  it('knows the parts a message can have, and nothing every object has', () => {
    expect(['picture', 'movie', 'sound'].every(isMediaPart)).toBe(true);
    expect(['', 'Picture', 'content', 'toString'].some(isMediaPart)).toBe(
      false
    );
  });
});
