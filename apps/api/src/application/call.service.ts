import type { CallEnd } from '@msgr/media';
import type { Call, Seat } from '../domain/call.js';
import { ChatId, visibleTo, type Chat } from '../domain/chat.js';
import type { InvalidInput, NotFound } from '../domain/errors.js';
import type { Result } from '../domain/result.js';
import type { User } from '../domain/user.js';
import type { Loaders } from './loaders.js';
import type { Dependencies } from './ports.js';
import type { Line, Place } from './switchboard.js';

export type CallService = ReturnType<typeof createCallService>;

export function createCallService(
  { switchboard, callEvents }: Dependencies,
  loaders: Loaders
) {
  return {
    /** The call on in a chat already shown to the viewer, if one is. */
    on: (chat: Chat): Call | null => switchboard.on(chat.id),

    /**
     * Calls everyone in one of the viewer's chats, or finds the call that's
     * on there already. Either way they join it by opening a line (`join`).
     */
    async start(
      viewer: User,
      chatId: string
    ): Promise<Result<Chat, InvalidInput | NotFound>> {
      const chat = visibleTo(
        await loaders.chat.load(ChatId(chatId)),
        viewer.id
      );
      if (!chat.ok) return chat;
      const call = switchboard.start(chat.value, viewer);
      return call.ok ? chat : call;
    },

    /**
     * Opens the viewer's line to a call in one of their chats, from the
     * seat their page had if it lost its last line to it. Anyone
     * else's call answers exactly like one that's over.
     */
    async join(
      viewer: User,
      callId: string,
      seat: Seat | null,
      line: Line
    ): Promise<Place | Extract<CallEnd, 'missing' | 'full'>> {
      const call = switchboard.find(callId);
      if (!call) return 'missing';
      const chat = visibleTo(await loaders.chat.load(call.chatId), viewer.id);
      if (!chat.ok) return 'missing';
      return switchboard.join(call.id, chat.value, viewer.id, seat, line);
    },

    /** The viewer won't answer the call, wherever it rings for them; one that doesn't is as it was. */
    decline(viewer: User, callId: string): true {
      const call = switchboard.find(callId);
      if (call) switchboard.decline(call.chatId, viewer.id);
      return true;
    },

    /** Each of the viewer's chats whose call begins, changes or ends, from now on. */
    changes(viewer: User): AsyncIterableIterator<Chat> {
      return callEvents.subscribe(viewer.id);
    },
  };
}
