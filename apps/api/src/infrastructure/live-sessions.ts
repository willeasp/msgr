import type { LiveSessions } from '../application/ports.js';
import type { UserId } from '../domain/user.js';

/** In process memory, like the PubSub: one API instance. */
export function createMemoryLiveSessions(): LiveSessions {
  const held = new Set<{
    readonly userId: UserId;
    readonly close: () => void;
  }>();

  return {
    hold(userId, close) {
      const one = { userId, close };
      held.add(one);
      return () => {
        held.delete(one);
      };
    },
    end(userId) {
      for (const one of held) {
        if (one.userId !== userId) continue;
        held.delete(one);
        one.close();
      }
    },
  };
}
