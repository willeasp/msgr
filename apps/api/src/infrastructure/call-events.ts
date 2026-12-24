import { PubSub, type PubSubEngine } from 'graphql-subscriptions';
import type { CallEvents } from '../application/ports.js';
import type { Chat } from '../domain/chat.js';
import type { UserId } from '../domain/user.js';

/**
 * Delivers each change to a chat's call on its participants' personal
 * topics, like `createPubSubMessageEvents`. In-process, as the calls are.
 */
export function createPubSubCallEvents(
  pubsub: PubSubEngine = new PubSub()
): CallEvents {
  const topic = (recipient: UserId) => `call-changed:${recipient}`;
  return {
    async publish(chat) {
      await Promise.all(
        chat.participantIds.map((id) => pubsub.publish(topic(id), chat))
      );
    },
    subscribe: (recipient) =>
      pubsub.asyncIterableIterator<Chat>(topic(recipient)),
  };
}
