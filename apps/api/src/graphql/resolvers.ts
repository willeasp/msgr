import { loadExisting } from '../application/loaders.js';
import { noteWords } from '../domain/call.js';
import { counterpart, type Chat, type ChatAdded } from '../domain/chat.js';
import type { Message } from '../domain/message.js';
import type { Typing } from '../domain/typing.js';
import type { User } from '../domain/user.js';
import type {
  ChatAddedReason,
  ChatKind,
  ContentKind,
  Resolvers,
} from './__generated__/resolvers.js';
import { requireViewer, startSession, type Context } from './context.js';
import { unwrap } from './errors.js';
import { giphyAddress } from './gifs.js';
import { mediaUrl, servedAvatar, servedPart } from './media.js';
import { DateTime } from './scalars.js';

/** The viewer as an admin; null for everyone else. */
const adminOf = (ctx: Context) =>
  ctx.viewer && ctx.services.admin.admit(ctx.viewer);

async function createSignInLink(ctx: Context, userId: string) {
  const admin = adminOf(ctx);
  return admin && unwrap(await ctx.services.signInLinks.create(admin, userId));
}

const useSignInLink = async (ctx: Context, code: string) =>
  startSession(ctx, unwrap(await ctx.services.signInLinks.redeem(code)));

/*
 * Root fields authorize and delegate to a service. Nested fields only walk
 * relations of something the viewer was already allowed to see, through the
 * request's loaders, so a whole query costs one batch per relation.
 */
export const resolvers: Resolvers = {
  DateTime,

  Query: {
    me: (_, __, { viewer }) => viewer,
    users: async (_, { query }, ctx) =>
      unwrap(await ctx.services.users.search(requireViewer(ctx), query)),
    chats: (_, __, ctx) => ctx.services.chats.listFor(requireViewer(ctx)),
    chat: async (_, { id }, ctx) => {
      const chat = await ctx.services.chats.find(requireViewer(ctx), id);
      return chat.ok ? chat.value : null;
    },
    messages: async (_, args, ctx) =>
      unwrap(await ctx.services.messages.list(requireViewer(ctx), args)),
    message: (_, { id }, ctx) =>
      ctx.services.messages.find(requireViewer(ctx), id),
    linkPreview: (_, { messageId }, ctx) =>
      ctx.services.linkPreviews.forMessage(requireViewer(ctx), messageId),
    channels: (_, __, ctx) => {
      requireViewer(ctx);
      return ctx.services.chats.listChannels();
    },
    pushKey: (_, __, ctx) => ctx.services.push.key(),
    gifsOn: (_, __, ctx) => ctx.services.gifs.on(),
    gifs: async (_, { search, after }, ctx) =>
      unwrap(
        await ctx.services.gifs.search(
          requireViewer(ctx),
          search ?? null,
          after ?? null
        )
      ),
    inviteRedeemable: async (_, { code }, ctx) =>
      (await ctx.services.invites.findRedeemable(code)) !== null,
    inviteEmail: async (_, { code }, ctx) =>
      (await ctx.services.invites.findRedeemable(code))?.email ?? null,
    signInLinkUser: (_, { code }, ctx) => ctx.services.signInLinks.userOf(code),
    passwordResetUser: (_, { code }, ctx) =>
      ctx.services.signInLinks.userOf(code),
    admin: (_, __, ctx) => adminOf(ctx),
  },

  Mutation: {
    sendCode: async (_, { input }, ctx) =>
      unwrap(await ctx.services.auth.sendCode(input)),
    signIn: async (_, { input }, ctx) =>
      startSession(ctx, unwrap(await ctx.services.auth.signIn(input))),
    join: async (_, { input }, ctx) =>
      startSession(ctx, unwrap(await ctx.services.auth.join(input))),
    login: async (_, credentials, ctx) =>
      startSession(ctx, unwrap(await ctx.services.auth.login(credentials))),
    logout: (_, __, ctx) => {
      ctx.cookie.clear();
      return true;
    },
    signUp: (_, _args, ctx) => unwrap(ctx.services.auth.signUp()),
    createInvite: (_, __, ctx) =>
      ctx.services.invites.create(requireViewer(ctx)),
    emailInvite: async (_, { email }, ctx) =>
      unwrap(await ctx.services.invites.email(requireViewer(ctx), email)),
    createSignInLink: (_, { userId }, ctx) => createSignInLink(ctx, userId),
    changeEmail: async (_, { userId, email }, ctx) => {
      const admin = adminOf(ctx);
      return (
        admin &&
        unwrap(await ctx.services.users.changeEmail(admin, userId, email))
      );
    },
    useSignInLink: (_, { code }, ctx) => useSignInLink(ctx, code),
    createPasswordReset: (_, { userId }, ctx) => createSignInLink(ctx, userId),
    resetPassword: (_, { code }, ctx) => useSignInLink(ctx, code),
    findOrCreateChat: async (_, { participantId }, ctx) =>
      unwrap(
        await ctx.services.chats.openDirect(requireViewer(ctx), participantId)
      ),
    sendMessage: async (_, { input }, ctx) =>
      unwrap(await ctx.services.messages.send(requireViewer(ctx), input)),
    markRead: async (_, { messageId }, ctx) =>
      unwrap(
        await ctx.services.messages.markRead(requireViewer(ctx), messageId)
      ),
    typing: async (_, { chatId }, ctx) =>
      unwrap(await ctx.services.messages.typing(requireViewer(ctx), chatId)),
    updateProfile: async (_, { input }, ctx) =>
      unwrap(
        await ctx.services.users.updateProfile(requireViewer(ctx), {
          name: input.name,
          avatar: input.avatar ?? null,
        })
      ),
    startCall: async (_, { chatId }, ctx) =>
      unwrap(await ctx.services.calls.start(requireViewer(ctx), chatId)),
    declineCall: (_, { callId }, ctx) =>
      ctx.services.calls.decline(requireViewer(ctx), callId),
    joinChannel: async (_, { name }, ctx) =>
      unwrap(await ctx.services.chats.joinChannel(requireViewer(ctx), name)),
    leaveChannel: async (_, { chatId }, ctx) =>
      unwrap(await ctx.services.chats.leaveChannel(requireViewer(ctx), chatId)),
    addToChannel: async (_, { chatId, userIds }, ctx) =>
      unwrap(
        await ctx.services.chats.addToChannel(
          requireViewer(ctx),
          chatId,
          userIds
        )
      ),
    enablePush: async (_, { subscription }, ctx) =>
      unwrap(await ctx.services.push.enable(requireViewer(ctx), subscription)),
    disablePush: (_, { endpoint }, ctx) =>
      ctx.services.push.disable(requireViewer(ctx), endpoint),
  },

  Subscription: {
    messageReceived: {
      subscribe: (_, __, ctx) => ctx.services.messages.feed(requireViewer(ctx)),
      resolve: (message: Message) => message,
    },
    typing: {
      subscribe: (_, __, ctx) =>
        ctx.services.messages.typists(requireViewer(ctx)),
      resolve: (event: Typing) => event,
    },
    chatAdded: {
      subscribe: (_, __, ctx) =>
        ctx.services.chats.additions(requireViewer(ctx)),
      resolve: (event: ChatAdded) => event,
    },
    profileChanged: {
      subscribe: (_, __, ctx) =>
        ctx.services.users.profileChanges(requireViewer(ctx)),
      resolve: (user: User) => user,
    },
    callChanged: {
      subscribe: (_, __, ctx) => ctx.services.calls.changes(requireViewer(ctx)),
      resolve: (chat: Chat) => chat,
    },
    watching: {
      subscribe: (_, { chatId }, ctx) =>
        ctx.services.push.watch(requireViewer(ctx), chatId),
      resolve: () => true,
    },
  },

  Admin: {
    storage: (admin, _, ctx) => ctx.services.admin.storage(admin),
  },

  Storage: {
    usedBytes: (storage) => storage.databaseBytes,
  },

  StoredContent: {
    kind: (content) => content.kind.toUpperCase() as ContentKind,
  },

  ChatAdded: {
    by: (event, _, { loaders }) => loadExisting(loaders.user, event.by),
    reason: (event) =>
      (event.reason === 'invite-accepted'
        ? 'INVITE_ACCEPTED'
        : 'ADDED_TO_CHANNEL') as ChatAddedReason,
  },

  Chat: {
    // A self chat is a direct chat with the viewer as its counterpart, to
    // clients: every shell, older ones too, shows it as one.
    kind: (chat) =>
      (chat.kind === 'self' ? 'DIRECT' : chat.kind.toUpperCase()) as ChatKind,
    title: async (chat, _, ctx) => {
      switch (chat.kind) {
        case 'group':
          return chat.title;
        case 'channel':
          return `#${chat.name}`;
        case 'direct':
        case 'self':
          return (
            await loadExisting(
              ctx.loaders.user,
              counterpart(chat, requireViewer(ctx).id)
            )
          ).name;
      }
    },
    counterpart: (chat, _, ctx) =>
      chat.kind === 'direct' || chat.kind === 'self'
        ? loadExisting(
            ctx.loaders.user,
            counterpart(chat, requireViewer(ctx).id)
          )
        : null,
    unreadCount: (chat, _, ctx) =>
      ctx.loaders.unread(requireViewer(ctx).id).load(chat.id),
    participants: (chat, _, { loaders }) =>
      Promise.all(
        chat.participantIds.map((id) => loadExisting(loaders.user, id))
      ),
    call: (chat, _, ctx) => ctx.services.calls.on(chat),
    messages: async (chat, page, ctx) =>
      unwrap(await ctx.services.messages.history(chat, page)),
  },

  Call: {
    startedBy: (call, _, { loaders }) =>
      loadExisting(loaders.user, call.startedBy),
    people: (call, _, { loaders }) =>
      Promise.all(call.people.map((id) => loadExisting(loaders.user, id))),
    ringing: (call, _, ctx) => call.ringing.includes(requireViewer(ctx).id),
  },

  CallNote: {
    missed: (note, _, ctx) => note.missedBy.includes(requireViewer(ctx).id),
  },

  ChannelListing: {
    name: (channel) => channel.name,
    participantCount: (channel) => channel.participantIds.length,
    joined: (channel, _, ctx) =>
      channel.participantIds.includes(requireViewer(ctx).id),
    chatId: (channel) => channel.id,
  },

  User: {
    avatar: servedAvatar,
  },

  Gif: {
    still: ({ still }) => giphyAddress(still),
    movie: ({ movie }) => giphyAddress(movie),
  },

  GifPage: {
    next: ({ next }) => (next === null ? null : String(next)),
  },

  MediaPart: { PICTURE: 'picture', MOVIE: 'movie', SOUND: 'sound' },
  Picture: {
    url: ({ source }) => mediaUrl(source),
  },

  Movie: {
    url: ({ source }) => mediaUrl(source),
  },

  Sound: {
    url: ({ source }) => mediaUrl(source),
  },

  Message: {
    content: ({ call, content }) => (call ? noteWords(call) : content),
    // Each part's size, and where its bytes are: never the bytes themselves.
    picture: (message) => servedPart(message, 'picture'),
    movie: (message) => servedPart(message, 'movie'),
    sound: (message) => servedPart(message, 'sound'),
    sender: (message, _, { loaders }) =>
      loadExisting(loaders.user, message.senderId),
    chat: (message, _, { loaders }) =>
      loadExisting(loaders.chat, message.chatId),
    readBy: (message, _, { loaders }) => loaders.reads.load(message.id),
  },

  MessageRead: {
    reader: (read, _, { loaders }) => loadExisting(loaders.user, read.readerId),
  },
};
