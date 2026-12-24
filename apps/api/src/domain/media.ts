import type { Brand } from './brand.js';
import type { InvalidInput } from './errors.js';
import { Movie, type MovieSize } from './movie.js';
import { Picture, type PictureCodec, type PictureSize } from './picture.js';
import { ok, type Result } from './result.js';
import { Sound, type SoundLength } from './sound.js';

/*
 * What a message can have attached. Everything that differs between a
 * picture, a movie and a sound is told by `part`, so code that only carries
 * one along (services, repositories, events) never names the three.
 */

/** What's known of a picture, movie or sound without its bytes: which it is, and its size. */
export type MediaSize =
  | ({ readonly part: 'picture' } & PictureSize)
  | ({ readonly part: 'movie' } & MovieSize)
  | ({ readonly part: 'sound' } & SoundLength);

/** Which part of a message its media is. */
export type MediaPart = MediaSize['part'];

const PARTS: Readonly<Record<MediaPart, true>> = {
  picture: true,
  movie: true,
  sound: true,
};
export const isMediaPart = (part: string): part is MediaPart =>
  Object.hasOwn(PARTS, part);

/** A picture, movie or sound whole: its bytes, checked once against its size, here. */
export type Media = Brand<
  { readonly size: MediaSize; readonly bytes: Uint8Array<ArrayBuffer> },
  'Media'
>;

const whole = (size: MediaSize, bytes: Uint8Array<ArrayBuffer>) =>
  ok({ size, bytes } as Media);

export const Media = {
  /** What the bytes are, if they're what `claimed` says. */
  parse(
    claimed: MediaSize,
    bytes: Uint8Array,
    codec: PictureCodec
  ): Result<Media, InvalidInput> {
    switch (claimed.part) {
      case 'picture': {
        const picture = Picture.parseBytes(
          { ...claimed, deflated: bytes },
          codec
        );
        return picture.ok ? whole(claimed, picture.value.deflated) : picture;
      }
      case 'movie': {
        const movie = Movie.parse({ ...claimed, coded: bytes });
        return movie.ok ? whole(claimed, movie.value.coded) : movie;
      }
      case 'sound': {
        const sound = Sound.parse({ ...claimed, coded: bytes });
        return sound.ok ? whole(claimed, sound.value.coded) : sound;
      }
    }
  },
};
