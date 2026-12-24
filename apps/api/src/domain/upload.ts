import type { Media } from './media.js';
import type { MessageId } from './message.js';
import { Movie } from './movie.js';
import { Picture } from './picture.js';
import { Sound } from './sound.js';
import type { UserId } from './user.js';

/**
 * A message's picture, movie or sound, put by its sender ahead of the
 * message, under the id the message will have (ADR 0018). The message takes
 * it as it's stored; until then it's its uploader's alone.
 */
export interface Upload {
  readonly id: MessageId;
  readonly uploaderId: UserId;
  readonly createdAt: Date;
  readonly media: Media;
}

/** How long an upload whose message never comes is kept. */
export const UPLOAD_KEPT_MS = 60 * 60 * 1000;

/**
 * How many uploads one person may have waiting for their messages: their
 * newest. A page sends one message at a time per chat, so this many are
 * never waiting at once, and nobody can fill the database with ones nobody
 * sees.
 */
export const UPLOADS_KEPT_EACH = 10;

/** The most an upload's bytes may be: the largest movie's. */
export const MAX_UPLOAD_BYTES = Math.max(
  Picture.MAX_BYTES,
  Movie.MAX_BYTES,
  Sound.MAX_BYTES
);
