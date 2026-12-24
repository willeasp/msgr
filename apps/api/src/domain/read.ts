import type { ChatId } from './chat.js';
import type { MessageId } from './message.js';
import type { UserId } from './user.js';

/**
 * That someone other than its sender has read a message, and when they first
 * did. Reading a chat up to a message reads every message before it too.
 */
export interface Read {
  readonly messageId: MessageId;
  readonly readerId: UserId;
  readonly at: Date;
}

/** Whoever read it first comes first; at the same moment, by reader. */
export const firstReadFirst = (a: Read, b: Read): number =>
  a.at.getTime() - b.at.getTime() ||
  (a.readerId < b.readerId ? -1 : a.readerId > b.readerId ? 1 : 0);

/**
 * How many messages in a chat are news to someone (`isNewsTo`) after the last
 * one they read or sent there: sending a message reads everything before it,
 * though having called doesn't. Joining starts
 * a newcomer just before the newest, so what came before isn't theirs to
 * catch up on.
 * Counted up to `UNREAD_LIMIT`.
 */
export interface Unread {
  readonly chatId: ChatId;
  readonly count: number;
}

/**
 * Unread is counted no further than this in a chat: the list says "99+"
 * past 99, and counting a channel someone never opens to its first message
 * would cost as much as it has.
 */
export const UNREAD_LIMIT = 100;

/** Someone's unread messages summed over every chat they're in: their app's badge. */
export interface UnreadTotal {
  readonly readerId: UserId;
  readonly total: number;
}
