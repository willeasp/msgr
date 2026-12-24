import { fromBase64 } from '@msgr/media';
import { randomUUID } from 'node:crypto';
import type { MessageService } from '../application/message.service.js';
import { Media, type MediaSize } from '../domain/media.js';
import type { User } from '../domain/user.js';
import { zlibPictureCodec } from '../infrastructure/zlib-picture-codec.js';
import { expectOk } from './harness.js';
import { movieBytes } from './movies.js';
import { pictureInput } from './pictures.js';
import { soundBytes } from './sounds.js';

/** What a browser puts ahead of its message: which part, its size, and its raw bytes. */
export interface Put {
  readonly raw: MediaSize;
  readonly bytes: Uint8Array;
}

/** A picture as a browser puts it: `pictureInput`'s, raw. */
export function pictureUpload(...args: Parameters<typeof pictureInput>): Put {
  const { width, height, bits } = pictureInput(...args);
  const bytes = fromBase64(bits);
  if (!bytes) throw new Error('not base64');
  return { raw: { part: 'picture', width, height }, bytes };
}

/** A movie as a browser puts it: `movieBytes`'. */
export function movieUpload(...args: Parameters<typeof movieBytes>): Put {
  const { coded, ...size } = movieBytes(...args);
  return { raw: { part: 'movie', ...size }, bytes: coded };
}

/** A sound as a browser puts it: `soundBytes`'. */
export function soundUpload(...args: Parameters<typeof soundBytes>): Put {
  const { coded, ...length } = soundBytes(...args);
  return { raw: { part: 'sound', ...length }, bytes: coded };
}

/** What was put, checked, as the server keeps it. */
export const mediaOf = ({ raw, bytes }: Put): Media =>
  expectOk(Media.parse(raw, bytes, zlibPictureCodec));

/** Puts a picture, movie or sound, then sends the message that names it, as a browser does. */
export async function sendUploaded(
  messages: MessageService,
  sender: User,
  { raw, bytes }: Put,
  message: { readonly chatId: string; readonly content?: string }
) {
  const id = randomUUID();
  expectOk(await messages.upload(sender, id, raw, bytes));
  return expectOk(
    await messages.send(sender, { id, ...message, uploaded: raw.part })
  );
}
