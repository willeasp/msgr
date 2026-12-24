import type { CallOutcome } from '../domain/call.js';
import type {
  ChannelChat,
  ChannelName,
  Chat,
  ChatAdded,
  ChatId,
  DirectChat,
  SelfChat,
  DirectPair,
} from '../domain/chat.js';
import type {
  CodeRequest,
  CodeRequestId,
  EmailCode,
} from '../domain/email-code.js';
import type { Unavailable } from '../domain/errors.js';
import type {
  GifOffset,
  GifPage,
  GifSearch,
  GiphyMedia,
} from '../domain/gif.js';
import type { Invite, InviteCode } from '../domain/invite.js';
import type { LinkPreview } from '../domain/link-preview.js';
import type { Url } from '../domain/link.js';
import type { Mail } from '../domain/mail.js';
import type { MediaPart } from '../domain/media.js';
import type { Message, MessageId, NewMessage } from '../domain/message.js';
import type { Page } from '../domain/page.js';
import type { Push, PushFailed, PushSubscription } from '../domain/push.js';
import type { Read, Unread, UnreadTotal } from '../domain/read.js';
import type { Result } from '../domain/result.js';
import type { SignInLink, SignInLinkCode } from '../domain/sign-in-link.js';
import type { StorageUsage } from '../domain/storage.js';
import type { PictureCodec } from '../domain/picture.js';
import type { Typing } from '../domain/typing.js';
import type { Upload } from '../domain/upload.js';
import type {
  Account,
  Credentials,
  Email,
  NewUser,
  PasswordHash,
  Profile,
  SearchTerm,
  SessionToken,
  User,
  UserId,
} from '../domain/user.js';

import type { Switchboard } from './switchboard.js';

/*
 * The seams between the application and the outside world. Production wires
 * the adapters in `infrastructure/`; tests wire the in-memory ones in
 * `testing/`. Keyed reads take many keys at once so DataLoader can batch them;
 * they return only what exists, in any order.
 */

export interface UserRepository {
  findByIds(ids: readonly UserId[]): Promise<User[]>;
  findCredentials(email: Email): Promise<Credentials | null>;
  /** Whoever a session is for; null once a sign-in link has ended it. */
  findBySession(claim: SessionClaim): Promise<User | null>;
  /** Replaces the user's name and picture; the user as they are now. */
  saveProfile(id: UserId, profile: Profile): Promise<User>;
  /** Replaces the user's email, unless someone else has it; race-safe. */
  saveEmail(id: UserId, email: Email): Promise<Result<User, 'EmailTaken'>>;
  /** Name or email contains `term` (case-insensitive), ordered by name. */
  search(
    term: SearchTerm,
    options: { readonly limit: number }
  ): Promise<User[]>;
}

export interface ChatRepository {
  findByIds(ids: readonly ChatId[]): Promise<Chat[]>;
  /** Most recently active first. */
  findByParticipant(userId: UserId): Promise<Chat[]>;
  /** Idempotent and race-safe: the pair's existing chat, or a new one. */
  saveDirect(pair: DirectPair): Promise<DirectChat>;
  /** Idempotent and race-safe: `owner`'s self chat, or a new one. */
  saveSelf(owner: UserId): Promise<SelfChat>;
  /** Every channel, ordered by name. */
  findChannels(): Promise<ChannelChat[]>;
  /**
   * The channel called `name`, with `userId` in it: created on first join.
   * Idempotent and race-safe. Joining is not activity.
   */
  joinChannel(name: ChannelName, userId: UserId): Promise<ChannelChat>;
  /** Takes `userId` out of a channel; a no-op if they weren't in it. Not activity. */
  leaveChannel(chatId: ChatId, userId: UserId): Promise<void>;
}

/** The bytes of a kept message's picture, movie or sound. */
export interface MessageMedia {
  readonly messageId: MessageId;
  /** Which part of the message the bytes are. */
  readonly part: MediaPart;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

/** Messages as kept: their media's sizes, and their bytes only when asked for. */
export interface MessageRepository {
  findByIds(ids: readonly MessageId[]): Promise<Message[]>;
  /**
   * For each chat, `page` counted from its newest message, returned oldest
   * first. Ties on `createdAt` are broken by id. A cursor that isn't one of
   * the chat's messages finds nothing in it.
   */
  findPages(chatIds: readonly ChatId[], page: Page): Promise<Message[]>;
  /** Each message's picture, movie or sound bytes; text alone is left out. */
  findMedia(ids: readonly MessageId[]): Promise<MessageMedia[]>;
  /**
   * Stores the message, marks its chat as active and forgets its sender's
   * upload under its id, if any, atomically. Null, and nothing changed, when
   * the id its sender chose is already a message's.
   */
  append(message: NewMessage): Promise<Message | null>;
}

/**
 * Pictures, movies and sounds put by their senders ahead of their messages
 * (ADR 0018), each under its message's id. A message takes its own as it's
 * stored (`MessageRepository.append`).
 */
export interface UploadRepository {
  /**
   * Keeps the upload, replacing its uploader's own under that id. False, and
   * nothing kept, when another uploader's upload has the id.
   */
  put(upload: Upload): Promise<boolean>;
  findByIds(ids: readonly MessageId[]): Promise<Upload[]>;
  /**
   * Forgets every upload put before `at`, and every one of `uploaderId`'s
   * but the `keep` they put last.
   */
  forget(at: Date, uploaderId: UserId, keep: number): Promise<void>;
}

/** Who has read what. Reading a chat up to a message reads every message before it too. */
export interface ReadRepository {
  /**
   * Records that `readerId` read the message's chat up to and including it,
   * at `at`. A no-op if they had already read that far.
   */
  markRead(message: Message, readerId: UserId, at: Date): Promise<void>;
  /**
   * For each message, everyone but its sender who has read it, and when they
   * first did. Messages nobody has read are left out.
   */
  findByMessageIds(ids: readonly MessageId[]): Promise<Read[]>;
  /**
   * Starts each reader just before the chat's newest message, as joining it
   * does: what came before isn't theirs to catch up on, and the newest waits
   * for them, unread. Someone who already has a place keeps it, and nothing
   * is marked read.
   */
  startReading(chatId: ChatId, readerIds: readonly UserId[]): Promise<void>;
  /**
   * For each chat, how many messages there are news to `readerId`
   * (`isNewsTo`) after the last one they read or sent, up to `UNREAD_LIMIT`.
   * Chats with none, and unknown chats, are left out.
   */
  countUnread(readerId: UserId, chatIds: readonly ChatId[]): Promise<Unread[]>;
  /**
   * For each reader, those counts summed over every chat they're in. Readers
   * with none are left out.
   */
  countAllUnread(readerIds: readonly UserId[]): Promise<UnreadTotal[]>;
}

export interface InviteRepository {
  create(invite: Invite): Promise<void>;
  /** Whom the invite would let in; null unless it's unused and, at `at`, not yet expired. */
  findRedeemable(
    code: InviteCode,
    at: Date
  ): Promise<Pick<Invite, 'email'> | null>;
  /**
   * Spends the invite on a new user, atomically: if anything fails, nothing
   * changes. A used, expired or unknown invite, or one for another email, is
   * `InviteUnavailable`.
   */
  redeem(
    code: InviteCode,
    user: NewUser,
    at: Date
  ): Promise<
    Result<
      Account & Pick<Invite, 'invitedBy'>,
      'InviteUnavailable' | 'EmailTaken'
    >
  >;
}

/** Codes emailed to prove an address, until they're used or expire. */
export interface EmailCodeRepository {
  /** Keeps a request, and forgets every one that, at `at`, has expired. */
  save(request: CodeRequest, at: Date): Promise<void>;
  /**
   * Spends the request on its code, atomically: the email that proves. Null
   * for the wrong code, which counts as one of the request's tries, and for a
   * request used, tried too often, unknown or, at `at`, expired.
   */
  redeem(id: CodeRequestId, code: EmailCode, at: Date): Promise<Email | null>;
}

/** Ways back in for people who can't get at their email, at most one each. */
export interface SignInLinkRepository {
  /** Keeps the link, in place of any its user had. */
  save(link: SignInLink): Promise<void>;
  /** Whose link the code is; null once it's used, replaced or, at `at`, expired. */
  findUser(code: SignInLinkCode, at: Date): Promise<User | null>;
  /**
   * Spends the link, atomically, ending every session its user had, letting go
   * of the browsers those notified and forgetting their password. Null, and
   * nothing changed, for a used, replaced, expired or unknown one.
   */
  redeem(code: SignInLinkCode, at: Date): Promise<Account | null>;
}

/** A browser's push subscription, and the user it notifies. */
export interface OwnedPushSubscription {
  readonly userId: UserId;
  readonly subscription: PushSubscription;
}

/** Where each user's browsers receive Web Push. A browser notifies one user at a time. */
export interface PushSubscriptionRepository {
  /** Upserts by endpoint: a browser someone else had now notifies `userId`, with its newest keys. */
  save(userId: UserId, subscription: PushSubscription): Promise<void>;
  findByUserIds(ids: readonly UserId[]): Promise<OwnedPushSubscription[]>;
  /** Forgets a browser; a no-op unless it notifies `userId`. */
  remove(endpoint: string, userId: UserId): Promise<void>;
}

export interface Repositories {
  readonly users: UserRepository;
  readonly chats: ChatRepository;
  readonly messages: MessageRepository;
  readonly uploads: UploadRepository;
  readonly reads: ReadRepository;
  readonly invites: InviteRepository;
  readonly emailCodes: EmailCodeRepository;
  readonly signInLinks: SignInLinkRepository;
  readonly pushSubscriptions: PushSubscriptionRepository;
}

/** Checks the passwords of the deprecated `login`; nobody sets one any more. */
export interface PasswordHasher {
  /**
   * With `hash === null` the password is checked against a decoy, so a login
   * for an unknown email takes as long as one with a wrong password.
   */
  verify(password: string, hash: PasswordHash | null): Promise<boolean>;
}

/** What a session's token says: who it's for, and the number it was issued under. */
export interface SessionClaim {
  readonly userId: UserId;
  readonly sessionVersion: number;
}

export interface TokenService {
  issue(account: Account): Promise<SessionToken>;
  /** What the token says, or `null` for anything forged, expired or malformed. */
  verify(token: string): Promise<SessionClaim | null>;
}

/** What people's sessions hold open in this process, which mustn't outlast them: their live feeds. */
export interface LiveSessions {
  /** Has `close` called if `userId`'s sessions end, until the returned function is called. */
  hold(userId: UserId, close: () => void): () => void;
  /** Closes everything `userId`'s sessions hold. */
  end(userId: UserId): void;
}

export interface MessageEvents {
  publish(message: Message, recipients: readonly UserId[]): Promise<void>;
  subscribe(recipient: UserId): AsyncIterableIterator<Message>;
}

/** Tells someone a chat now includes them, live. */
export interface ChatEvents {
  publish(event: ChatAdded, recipient: UserId): Promise<void>;
  subscribe(recipient: UserId): AsyncIterableIterator<ChatAdded>;
}

/** Tells everyone in a chat that its call began, changed or ended, live. */
export interface CallEvents {
  publish(chat: Chat): Promise<void>;
  /** Each chat of `recipient`'s whose call isn't as it was. */
  subscribe(recipient: UserId): AsyncIterableIterator<Chat>;
}

/** Counts a call that's over: how it went, and how long it was from when someone answered. Never whose. */
export type CountCall = (outcome: CallOutcome, seconds: number) => void;

/** Tells a chat's other participants that someone is writing to it, live. */
export interface TypingEvents {
  publish(event: Typing, recipients: readonly UserId[]): Promise<void>;
  subscribe(recipient: UserId): AsyncIterableIterator<Typing>;
}

/** Tells everyone who shares a chat with someone that their profile changed, live. */
export interface ProfileEvents {
  publish(user: User, recipients: readonly UserId[]): Promise<void>;
  subscribe(recipient: UserId): AsyncIterableIterator<User>;
}

/** Who has which chat open in a visible window right now. Its messages don't notify them. */
export interface Watching {
  /** Counts `userId` as watching `chatId` until the returned function is called. */
  watch(userId: UserId, chatId: ChatId): () => void;
  isWatching(userId: UserId, chatId: ChatId): boolean;
}

/** Sends one notification to one browser through its push service. */
export interface PushSender {
  /** 'gone' when the browser has unsubscribed, or never can be reached. */
  send(
    subscription: PushSubscription,
    push: Push
  ): Promise<Result<'sent' | 'gone', PushFailed>>;
}

export type Clock = () => Date;

/** Reads a page for its card. Never throws: anything a site gets wrong is null. */
export interface LinkPreviewer {
  preview(url: Url): Promise<LinkPreview | null>;
}

/** GIPHY: its GIFs, a page at a time, and the files they're made of. */
export interface Giphy {
  /** A page of GIFs for the words, or of trending ones without, from `offset`. */
  search(
    words: GifSearch | null,
    offset: GifOffset
  ): Promise<Result<GifPage, Unavailable>>;
  /** The file at one of GIPHY's addresses, as it arrives; null if GIPHY has none, or none of a kind it may send. */
  file(url: GiphyMedia): Promise<GiphyFile | null>;
}

/**
 * A still or a movie of a GIF, as GIPHY sends it: its type, its length if
 * known, and its bytes as they come. Whoever takes it reads the body or
 * cancels it, so GIPHY's answer is let go either way.
 */
export interface GiphyFile {
  readonly type: string;
  readonly length: number | null;
  readonly body: ReadableStream<Uint8Array>;
}

/** A fresh, unguessable invite code. */
export type InviteCodes = () => InviteCode;

/** A fresh request id and code, neither to be guessed. */
export type EmailCodes = () => Pick<CodeRequest, 'id' | 'code'>;

/**
 * Sends an email: `refused` if no mail can go to such an address, which is
 * whoever typed it's to put right. Throws if it couldn't be handed over.
 */
export interface Mailer {
  send(to: Email, mail: Mail): Promise<'sent' | 'refused'>;
}

/** A fresh, unguessable sign-in link code. */
export type SignInLinkCodes = () => SignInLinkCode;

/** Counts attempts per key and refuses a key that has had too many lately. */
export interface Throttle {
  /** Records an attempt; `false` if `key` is already over its limit. */
  attempt(key: string): boolean;
}

/** Measures the database: its size, its tables' and what each kind of content takes up. */
export interface StorageGauge {
  measure(): Promise<StorageUsage>;
}

/** Everything the application needs from the outside world. */
export interface Ports {
  readonly repositories: Repositories;
  readonly passwords: PasswordHasher;
  readonly tokens: TokenService;
  readonly events: MessageEvents;
  readonly chatEvents: ChatEvents;
  readonly profileEvents: ProfileEvents;
  readonly typingEvents: TypingEvents;
  readonly callEvents: CallEvents;
  readonly countCall: CountCall;
  readonly clock: Clock;
  readonly inviteCodes: InviteCodes;
  readonly signInLinkCodes: SignInLinkCodes;
  readonly emailCodes: EmailCodes;
  readonly mailer: Mailer;
  readonly throttle: Throttle;
  /** The address people open the app at, for the links in its mail. */
  readonly site: string;
  /** Counts what's emailed: codes, each a few more guesses too, and invites. */
  readonly mailThrottle: Throttle;
  /** Counts every invite emailed, so that they leave the day's mail to codes. */
  readonly inviteMailThrottle: Throttle;
  readonly linkPreviewer: LinkPreviewer;
  /** Null while GIFs are off: the server has no GIPHY_API_KEY. */
  readonly giphy: Giphy | null;
  readonly pictures: PictureCodec;
  readonly pushSender: PushSender;
  /** The VAPID public key browsers subscribe with; null while push is off. */
  readonly pushKey: string | null;
  readonly watching: Watching;
  readonly liveSessions: LiveSessions;
  /** The STUN server callers ask for their own addresses, to reach each other directly; null for none. */
  readonly stunUrl: string | null;
  /** Whoever may see the admin page and make sign-in links. */
  readonly admins: readonly Email[];
  readonly storageGauge: StorageGauge;
  /** The database plan's allowance, in bytes; null when none is set. */
  readonly storageLimit: number | null;
}

/** All it runs on: the world through its ports, and every call that's on, which outlasts any one request (ADR 0020). */
export interface Dependencies extends Ports {
  readonly switchboard: Switchboard;
}
