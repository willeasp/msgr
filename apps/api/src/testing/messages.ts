import type { CallNote } from '../domain/call.js';
import type { ChatId } from '../domain/chat.js';
import type { Media, MediaSize } from '../domain/media.js';
import {
  callBody,
  MessageId,
  type Message,
  type MessageContent,
  type NewMessage,
} from '../domain/message.js';
import type { UserId } from '../domain/user.js';

/** What a test says of a message: only what it's about, the rest being a plain one's. */
interface Said<M> {
  readonly id?: MessageId;
  readonly chat: { readonly id: ChatId };
  readonly sender: { readonly id: UserId };
  /** Words, media, or both; "hi" when it's about neither. */
  readonly content?: string;
  readonly media?: M;
  readonly at?: string;
}

const sent = <M>({ chat, sender, content, media, at }: Said<M>) => ({
  chatId: chat.id,
  senderId: sender.id,
  createdAt: new Date(at ?? '2030-01-01T00:00:00Z'),
  ...(media !== undefined && content === undefined
    ? { content: null, media }
    : {
        content: (content ?? 'hi') as MessageContent,
        media: media ?? null,
      }),
});

/** A message about to be stored, its media whole. */
export const newMessage = (said: Said<Media>): NewMessage => ({
  ...sent(said),
  id: said.id,
});

/** The note a call leaves, about to be stored. */
export const newNote = ({
  chat,
  sender,
  at,
  ...call
}: Pick<Said<never>, 'chat' | 'sender' | 'at'> & CallNote): NewMessage => ({
  ...newMessage({ chat, sender, at }),
  ...callBody(call),
});

/** A message as kept, its media's size alone. */
export const keptMessage = (said: Said<MediaSize>): Message => ({
  ...sent(said),
  id: said.id ?? MessageId('m'),
  call: null,
});
