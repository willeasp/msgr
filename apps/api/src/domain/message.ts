import type { Brand } from './brand.js';
import type { ChatId } from './chat.js';
import { invalidInput, type InvalidInput } from './errors.js';
import type { Movie, MovieSize } from './movie.js';
import type { Picture, PictureSize } from './picture.js';
import { err, ok, type Result } from './result.js';
import type { Sound, SoundLength } from './sound.js';
import type { UserId } from './user.js';

export type MessageId = Brand<string, 'MessageId'>;

/** A version 4 UUID, lowercase, as `crypto.randomUUID()` makes them. */
const CHOSEN_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** A message's id: the server's own, or one its sender chose (`parseChosen`). */
export const MessageId = Object.assign(
  (value: string): MessageId => value as MessageId,
  {
    /**
     * An id a sender chose for their message before sending it, so the
     * message shown at once and the one stored are the same, and a retry
     * can't post it twice: a version 4 UUID, never one of the server's own.
     */
    parseChosen(raw: string): Result<MessageId, InvalidInput> {
      return CHOSEN_ID.test(raw)
        ? ok(raw as MessageId)
        : err(invalidInput('id', 'A message id is a version 4 UUID'));
    },
  }
);

/**
 * That a sender's chosen id is a stored message's they can't have, or
 * another sender's upload's: they must choose another.
 */
export const idTaken = (): InvalidInput =>
  invalidInput('id', 'That message id is taken');

interface Sent {
  readonly id: MessageId;
  readonly chatId: ChatId;
  readonly senderId: UserId;
  readonly createdAt: Date;
}

/** A picture, a movie or a sound, as P, M or S: one of them, never two. */
export type Attached<P, M, S> =
  | { readonly picture: P; readonly movie: null; readonly sound: null }
  | { readonly picture: null; readonly movie: M; readonly sound: null }
  | { readonly picture: null; readonly movie: null; readonly sound: S };
type Unattached = {
  readonly picture: null;
  readonly movie: null;
  readonly sound: null;
};
const unattached: Unattached = { picture: null, movie: null, sound: null };

/**
 * Text, a picture, a movie or a sound, or text with one of them; never
 * neither. When there is no text, something is attached, and the type says
 * so. P, M and S are how much of the picture, movie or sound is held.
 */
type Body<P, M, S> =
  | ({ readonly content: MessageContent } & (Attached<P, M, S> | Unattached))
  | ({ readonly content: null } & Attached<P, M, S>);

/** What a message says as it's sent: its picture, movie or sound whole. */
export type MessageBody = Body<Picture, Movie, Sound>;

/**
 * What a kept message says: its picture's, movie's or sound's size, never
 * their bytes, which are fetched on their own (`MessageRepository.findMedia`)
 * and only by whoever shows them.
 */
export type KeptBody = Body<PictureSize, MovieSize, SoundLength>;

export const MessageBody = {
  /** Words alone. */
  words: (content: MessageContent): Body<never, never, never> => ({
    content,
    ...unattached,
  }),

  /** A picture, movie or sound, with words or without. */
  attaching: <P, M, S>(
    content: MessageContent | null,
    attached: Attached<P, M, S>
  ): Body<P, M, S> =>
    content === null ? { content, ...attached } : { content, ...attached },

  /**
   * From where each is kept on its own, null when it's not there: null for
   * what no message is, nothing at all or two things attached.
   */
  ofParts<P extends object, M extends object, S extends object>(
    content: MessageContent | null,
    picture: P | null,
    movie: M | null,
    sound: S | null
  ): Body<P, M, S> | null {
    if (picture && !movie && !sound) {
      return MessageBody.attaching<P, M, S>(content, {
        ...unattached,
        picture,
      });
    }
    if (movie && !picture && !sound) {
      return MessageBody.attaching<P, M, S>(content, { ...unattached, movie });
    }
    if (sound && !picture && !movie) {
      return MessageBody.attaching<P, M, S>(content, { ...unattached, sound });
    }
    return content !== null && !picture && !movie && !sound
      ? MessageBody.words(content)
      : null;
  },
};

/** Posted by a participant to a chat, as kept: its media's bytes apart. */
export type Message = Sent & KeptBody;

/** A message accepted but not yet stored, its media whole: under its sender's chosen id, or a new one of the server's. */
export type NewMessage = Omit<Sent, 'id'> & {
  readonly id?: MessageId;
} & MessageBody;

/** The part of a message that has bytes of its own. */
export type MediaPart = 'picture' | 'movie' | 'sound';

/** Which part of the message has bytes of its own; null for text alone. */
export const mediaPartOf = (
  message: Body<object, object, object> | Attached<object, object, object>
): MediaPart | null =>
  message.picture
    ? 'picture'
    : message.movie
    ? 'movie'
    : message.sound
    ? 'sound'
    : null;

/** Trimmed, non-blank, bounded message text. */
export type MessageContent = Brand<string, 'MessageContent'>;
export const MessageContent = {
  MAX_LENGTH: 4000,
  parse(raw: string): Result<MessageContent, InvalidInput> {
    const content = raw.trim();
    if (content.length === 0) {
      return err(invalidInput('content', 'Message must not be blank'));
    }
    if (content.length > MessageContent.MAX_LENGTH) {
      return err(
        invalidInput(
          'content',
          `Message must be at most ${MessageContent.MAX_LENGTH} characters`
        )
      );
    }
    return ok(content as MessageContent);
  },
};

/**
 * A message as its sender asks for it: words alone, or what they put ahead
 * of it, with words or without. An upload is put under its message's id, so
 * a draft that names one always has it; and there's never one of nothing.
 */
export type MessageDraft =
  | {
      readonly uploaded: null;
      /** Chosen by the sender, or left to the server. */
      readonly id: MessageId | undefined;
      readonly content: MessageContent;
    }
  | {
      readonly uploaded: MediaPart;
      readonly id: MessageId;
      readonly content: MessageContent | null;
    };

export const MessageDraft = {
  parse(raw: {
    readonly id?: string | null;
    readonly content?: string | null;
    readonly uploaded?: MediaPart | null;
  }): Result<MessageDraft, InvalidInput> {
    const id = raw.id == null ? ok(undefined) : MessageId.parseChosen(raw.id);
    if (!id.ok) return id;
    const content =
      raw.content == null ? ok(null) : MessageContent.parse(raw.content);
    if (!content.ok) return content;
    if (raw.uploaded) {
      return id.value
        ? ok({ uploaded: raw.uploaded, id: id.value, content: content.value })
        : err(invalidInput('id', 'Send an upload under its message’s id'));
    }
    return content.value === null
      ? err(
          invalidInput(
            'content',
            'Write something or attach a picture, a movie or a sound'
          )
        )
      : ok({ uploaded: null, id: id.value, content: content.value });
  },
};
