import type { Brand } from './brand.js';
import type { CallNote } from './call.js';
import type { ChatId } from './chat.js';
import { invalidInput, type InvalidInput } from './errors.js';
import type { Media, MediaPart, MediaSize } from './media.js';
import { err, ok, type Result } from './result.js';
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

/**
 * Text, a picture, a movie or a sound, or text with one of them; never
 * neither. When there is no text, something is attached, and the type says
 * so. `M` is how much of what's attached is held.
 */
type Body<M> =
  | { readonly content: MessageContent; readonly media: M | null }
  | { readonly content: null; readonly media: M };

/** A body of these words and this media; null for neither, which no message is. */
export const bodyOf = <M>(
  content: MessageContent | null,
  media: M | null
): Body<M> | null => {
  if (content !== null) return { content, media };
  return media === null ? null : { content, media };
};

/**
 * A call's note (domain/call.ts), which the server posts when it's over, as
 * whoever started it: nothing anyone wrote or attached.
 */
export interface CallBody {
  readonly content: null;
  readonly media: null;
  readonly call: CallNote;
}
export const callBody = (call: CallNote): CallBody => ({
  content: null,
  media: null,
  call,
});

/** What a message says as it's sent: its media whole. */
export type MessageBody = Body<Media>;

/**
 * Posted by a participant to a chat, as kept: its media's size, never its
 * bytes, which are fetched on their own (`MessageRepository.findMedia`) and
 * only by whoever shows them.
 */
export type Message = Sent &
  ((Body<MediaSize> & { readonly call: null }) | CallBody);

/**
 * Whether they wrote it, and so had read all before it. A call's note is
 * nobody's writing, though it's posted as whoever started the call.
 */
export const isWrittenBy = (
  { senderId, call }: Pick<Message, 'senderId' | 'call'>,
  person: UserId
): boolean => !call && senderId === person;

/**
 * Whether it's something for them to read, counted unread until they have
 * and worth notifying them of: what others wrote, and the note of a call
 * they missed. Anyone else knows of the call.
 */
export const isNewsTo = (
  message: Pick<Message, 'senderId' | 'call'>,
  person: UserId
): boolean =>
  message.call
    ? message.call.missedBy.includes(person)
    : !isWrittenBy(message, person);

/** A message accepted but not yet stored, its media whole: under its sender's chosen id, or a new one of the server's. */
export type NewMessage = Omit<Sent, 'id'> & {
  readonly id?: MessageId;
} & ((MessageBody & { readonly call?: null }) | CallBody);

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
