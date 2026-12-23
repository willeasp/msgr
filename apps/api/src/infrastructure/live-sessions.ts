import type { LiveSessions } from '../application/ports.js';
import type { UserId } from '../domain/user.js';

/** In process memory, like the PubSub: one API instance. */
export function createMemoryLiveSessions(): LiveSessions {
  const held = new Map<UserId, Set<() => void>>();

  return {
    hold(userId, close) {
      const theirs = held.get(userId) ?? new Set();
      held.set(userId, theirs);
      theirs.add(close);
      return () => {
        theirs.delete(close);
        // Only its own: someone let go of may be holding a new one by now.
        if (theirs.size === 0 && held.get(userId) === theirs) {
          held.delete(userId);
        }
      };
    },
    end(userId) {
      const theirs = held.get(userId) ?? [];
      held.delete(userId);
      for (const close of theirs) close();
    },
  };
}
