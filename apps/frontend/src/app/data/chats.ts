import type { ApolloCache } from '@apollo/client';
import {
  withChat,
  withMessage,
  withReceivedMessage,
  type ChatRow,
  type ReceivedMessage,
  type Receiver,
} from '../../lib/chat-list';
import { gql } from '../../lib/__generated__';
import type { GetChatMessagesQuery } from '../../lib/__generated__/graphql';
import { HISTORY_PAGE } from '../../lib/history';
import { withStored } from '../../lib/outbox';

/*
 * The chats the whole app reads and keeps current: the list, a chat's
 * header, and its history. Each is cached once, so every window showing
 * them agrees; what changes them goes through `recordMessage`, `recordChat`
 * and `recordRead`, the only writes.
 */

/**
 * What the app keeps of a chat's call. The one place it's written, for every
 * operation that brings a chat: ringing and the badge read the cached list
 * only while each chat in it is whole, so one that brought less would
 * silence them.
 */
gql(`
  fragment CallOn on Call {
    id
    ringing
    startedBy {
      id
      name
    }
    people {
      id
    }
  }
`);

/** The viewer's chats, most recently active first, each with its newest message. */
export const GET_CHATS = gql(`
  query GetChats {
    chats {
      id
      kind
      title
      unreadCount
      call {
        ...CallOn
      }
      counterpart {
        id
        name
        avatar {
          width
          height
          url
        }
      }
      participants {
        id
        name
      }
      messages(limit: 1) {
        id
        content
        movie {
          frames
        }
        sound {
          frames
        }
        createdAt
      }
    }
  }
`);

/** A chat's title and people, for its window and its dialogs. */
export const GET_CHAT_DATA = gql(`
  query GetChatData($chatId: ID!) {
    chat(id: $chatId) {
      id
      kind
      title
      call {
        ...CallOn
      }
      counterpart {
        id
        name
        avatar {
          width
          height
          url
        }
      }
      participants {
        id
        name
        email
        avatar {
          width
          height
          url
        }
      }
    }
  }
`);

/**
 * A page of a chat's history, oldest first: its newest messages, or those
 * before `before`. The cache keeps one history per chat however it was paged
 * (lib/cache.ts); a page is `HISTORY_PAGE` long (lib/history.ts).
 */
export const GET_CHAT_MESSAGES = gql(`
  query GetChatMessages($chatId: ID!, $before: ID, $limit: Int!) {
    messages(chatId: $chatId, limit: $limit, before: $before) {
      id
      content
      picture {
        width
        height
        url
      }
      movie {
        width
        height
        frames
        url
      }
      sound {
        frames
        url
      }
      call {
        missed
      }
      sender {
        id
        name
        avatar {
          width
          height
          url
        }
      }
      createdAt
    }
  }
`);

/**
 * The one way a message gets into the cache, whether the feed brought it or
 * the viewer just sent it: onto the chat list, counted unread unless
 * `receiver` is reading it, and into the chat's history, together, so the
 * two can't disagree. Hence sending selects all the feed does.
 */
export function recordMessage(
  cache: ApolloCache,
  message: ReceivedMessage,
  receiver: Receiver
) {
  cache.updateQuery({ query: GET_CHATS }, (existing) =>
    existing
      ? { chats: [...withReceivedMessage(existing.chats, message, receiver)] }
      : existing
  );
  // The chat's history too, open or not, so it is current when opened.
  const { chat, id, content, picture, movie, sound, call, createdAt, sender } =
    message;
  cache.updateQuery(
    {
      query: GET_CHAT_MESSAGES,
      variables: { chatId: chat.id, limit: HISTORY_PAGE },
    },
    (existing) =>
      existing && {
        // Sent and delivered both arrive here; whichever is second changes nothing.
        messages: [
          ...withMessage(existing.messages, {
            __typename: 'Message' as const,
            id,
            content,
            picture,
            movie,
            sound,
            call,
            createdAt,
            sender,
          }),
        ],
      }
  );
}

/**
 * Messages the viewer sent that the server stored after their chat's
 * history was fetched, so it doesn't hold them: into it, each in its place
 * (`withStored`), so what arrives later shows after it. Those older than
 * all it holds stay out, for the page before to bring.
 */
export function recordStored(
  cache: ApolloCache,
  chatId: string,
  stored: readonly GetChatMessagesQuery['messages'][number][]
) {
  cache.updateQuery(
    {
      query: GET_CHAT_MESSAGES,
      variables: { chatId, limit: HISTORY_PAGE },
    },
    (existing) => {
      if (!existing) return existing;
      const messages = withStored(existing.messages, stored);
      return messages === existing.messages
        ? existing
        : { messages: [...messages] };
    }
  );
}

/** The viewer has read a chat to its newest message: none of it is unread. */
export function recordRead(cache: ApolloCache, chatId: string) {
  cache.modify({
    id: cache.identify({ __typename: 'Chat', id: chatId }),
    fields: { unreadCount: () => 0 },
  });
}

/** A chat that now includes the viewer, onto the chat list. */
export function recordChat(cache: ApolloCache, chat: ChatRow) {
  cache.updateQuery({ query: GET_CHATS }, (existing) =>
    existing ? { chats: [...withChat(existing.chats, chat)] } : existing
  );
}

/**
 * Calls `look` with the viewer's chats as the cache has them, now and each
 * time they change, until it's stopped by what this returns. A watch, not a
 * query: it asks the server for nothing, renders nothing, and leaves the
 * list to whoever shows it, so catching up still fetches it when nothing
 * does (`catchUp`).
 */
export const watchChats = (
  cache: ApolloCache,
  look: (chats: readonly ChatRow[]) => void
): (() => void) =>
  cache.watch({
    query: GET_CHATS,
    optimistic: true,
    immediate: true,
    callback: ({ result, complete }) => {
      if (complete && result) look(result.chats);
    },
  });
