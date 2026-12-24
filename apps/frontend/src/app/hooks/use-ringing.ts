import { useApolloClient } from '@apollo/client/react';
import { RING_MS } from '@msgr/media';
import { useEffect, useState } from 'react';
import { ringingIn } from '../../lib/chat-list';
import { stopNotifyingOfCall } from '../browser/service-worker';
import { GET_CHATS } from '../data/chats';

/** A call ringing for the viewer. */
export interface Ringing {
  readonly callId: string;
  readonly chatId: string;
  /** The chat's: the caller's own name in a direct one. */
  readonly title: string;
  readonly by: { readonly id: string; readonly name: string };
  readonly group: boolean;
}

/**
 * The call ringing for the viewer now, as the cached chat list says: the
 * feed brings each as it begins, and stops it as it's answered, declined or
 * given up on, on whichever device. A watch on the cache, as the badge's is,
 * so a message arriving renders nothing here. One the server never says has
 * stopped (the network went meanwhile) stops by itself. As it stops, so
 * does its notification.
 */
export function useRinging(): Ringing | null {
  const client = useApolloClient();
  const [ringing, setRinging] = useState<Ringing | null>(null);

  useEffect(
    () =>
      client.cache.watch({
        query: GET_CHATS,
        optimistic: true,
        immediate: true,
        callback: ({ result, complete }) => {
          if (!complete || !result) return;
          const chat = ringingIn(result.chats);
          const call = chat?.call;
          setRinging((was) => {
            if (!chat || !call) return null;
            return was?.callId === call.id
              ? was
              : {
                  callId: call.id,
                  chatId: chat.id,
                  title: chat.title,
                  by: call.startedBy,
                  group: !chat.counterpart,
                };
          });
        },
      }),
    [client]
  );

  useEffect(() => {
    if (!ringing) return;
    const timer = setTimeout(() => setRinging(null), RING_MS + 2000);
    return () => {
      clearTimeout(timer);
      // Left up, it only says so a little longer: the worker takes it away.
      stopNotifyingOfCall(ringing.chatId).catch(() => undefined);
    };
  }, [ringing]);

  return ringing;
}
