import type { Media, MediaSize } from '../../domain/media.js';

/*
 * A message and an upload keep a picture, movie or sound in the same
 * columns: its bytes in one named for its part, and its size beside them.
 * This file turns them into media and back; besides it, only SQL names them
 * (an upload's `put`, the storage gauge). A CHECK keeps each part's size set
 * exactly when its bytes are, and never two parts.
 */

/** The columns that say which part there is, and its size: never its bytes. */
export const mediaSizeFields = {
  pictureWidth: true,
  pictureHeight: true,
  movieWidth: true,
  movieHeight: true,
  movieFrames: true,
  soundFrames: true,
} as const;

/** The columns that hold each part's bytes. */
export const mediaBytesFields = {
  picture: true,
  movie: true,
  sound: true,
} as const;

type SizeRow = Readonly<Record<keyof typeof mediaSizeFields, number | null>>;
type BytesRow<B = Uint8Array> = Readonly<
  Record<keyof typeof mediaBytesFields, B | null>
>;

type MediaRow = SizeRow & BytesRow<Uint8Array<ArrayBuffer>>;

const EMPTY: MediaRow = {
  picture: null,
  pictureWidth: null,
  pictureHeight: null,
  movie: null,
  movieWidth: null,
  movieHeight: null,
  movieFrames: null,
  sound: null,
  soundFrames: null,
};

/** What each column holds for `media`, or for none. */
export function toMediaColumns(media: Media | null): MediaRow {
  if (!media) return EMPTY;
  const { size, bytes } = media;
  switch (size.part) {
    case 'picture':
      return {
        ...EMPTY,
        picture: bytes,
        pictureWidth: size.width,
        pictureHeight: size.height,
      };
    case 'movie':
      return {
        ...EMPTY,
        movie: bytes,
        movieWidth: size.width,
        movieHeight: size.height,
        movieFrames: size.frames,
      };
    case 'sound':
      return { ...EMPTY, sound: bytes, soundFrames: size.frames };
  }
}

/** Which part a row holds, and its size; null for none. Throws for two, which its CHECK refuses. */
export function toMediaSize(row: SizeRow): MediaSize | null {
  const sizes: MediaSize[] = [];
  if (row.pictureWidth !== null && row.pictureHeight !== null) {
    sizes.push({
      part: 'picture',
      width: row.pictureWidth,
      height: row.pictureHeight,
    });
  }
  if (
    row.movieWidth !== null &&
    row.movieHeight !== null &&
    row.movieFrames !== null
  ) {
    sizes.push({
      part: 'movie',
      width: row.movieWidth,
      height: row.movieHeight,
      frames: row.movieFrames,
    });
  }
  if (row.soundFrames !== null) {
    sizes.push({ part: 'sound', frames: row.soundFrames });
  }
  if (sizes.length > 1) throw new Error('A row holds two media');
  return sizes[0] ?? null;
}

/** The part a row holds, with its bytes; null for none. */
export function toMediaBytes({ picture, movie, sound }: BytesRow) {
  if (picture) return { part: 'picture', bytes: copy(picture) } as const;
  if (movie) return { part: 'movie', bytes: copy(movie) } as const;
  if (sound) return { part: 'sound', bytes: copy(sound) } as const;
  return null;
}

/** The media a row holds, whole, as it was checked before it was kept; null for none. */
export function toMedia(row: SizeRow & BytesRow): Media | null {
  const size = toMediaSize(row);
  const kept = toMediaBytes(row);
  if (!size && !kept) return null;
  if (!size || !kept || size.part !== kept.part) {
    throw new Error("A row's media and its size disagree");
  }
  return { size, bytes: kept.bytes } as Media;
}

const copy = (bytes: Uint8Array) => new Uint8Array(bytes);
