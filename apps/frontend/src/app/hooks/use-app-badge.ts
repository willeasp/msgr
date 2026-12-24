import { useEffect } from 'react';
import { useApolloClient } from '@apollo/client/react';
import { showBadge } from '../browser/badge';
import { watchChats } from '../data/chats';

/**
 * Keeps the app's badge at the viewer's unread messages, every chat's
 * together, as the cached chat list counts them: up as they arrive, down as
 * they're read. Only from a page someone can see, and again on being seen: a
 * hidden one may be behind (read in another tab or on another device), and
 * the service worker sets the server's total with each push meanwhile.
 */
export function useAppBadge() {
  const client = useApolloClient();
  useEffect(() => {
    let total: number | null = null;
    const show = () => {
      if (total !== null && document.visibilityState === 'visible') {
        showBadge(total);
      }
    };
    const stop = watchChats(client.cache, (chats) => {
      total = chats.reduce((sum, chat) => sum + chat.unreadCount, 0);
      show();
    });
    document.addEventListener('visibilitychange', show);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', show);
    };
  }, [client]);
}
