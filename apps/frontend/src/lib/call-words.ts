import type { CallState, Over } from './call';
import type { Size } from './full-size';

/*
 * What a call says of itself on screen, and how its pictures are laid out.
 */

/** Why one couldn't begin, beside how one ends. */
export type Ending = Over | 'failed';

/** Why it's over, for whoever was in it; null when they know, having hung up. */
export function overWords(over: Ending): string | null {
  switch (over) {
    case 'left':
      return null;
    case 'ended':
      return 'The call is over.';
    case 'declined':
      return 'They can’t talk now.';
    case 'unanswered':
      return 'Nobody answered.';
    case 'elsewhere':
      return 'You joined this call somewhere else.';
    case 'missing':
      return 'This call is over.';
    case 'full':
      return 'This call is full.';
    case 'outdated':
      return 'Msgr has been updated. Choose Special → Restart to Update, then call again.';
    case 'lost':
      return 'The connection was lost.';
    case 'failed':
      return 'The call couldn’t begin. Try again.';
  }
}

/** Whether to stay on screen until it's read: something may need doing about it. */
export const needsReading = (over: Ending): boolean =>
  over === 'full' ||
  over === 'outdated' ||
  over === 'lost' ||
  over === 'failed' ||
  over === 'elsewhere';

/** What a call is waiting for, or null when it's just on. `rings` in chats whose people it calls. */
export function waitingWords(
  state: Pick<
    CallState,
    'connected' | 'people' | 'ringing' | 'since' | 'over'
  > | null
): string | null {
  if (!state) return 'Calling…';
  if (state.over) return null;
  if (!state.connected) {
    return state.since === null && state.people.length === 0
      ? 'Calling…'
      : 'Reconnecting…';
  }
  if (state.people.length === 0) {
    return state.ringing.length > 0 ? 'Ringing…' : 'Waiting for others…';
  }
  // One of two who's gone quiet is the whole call.
  return state.people.every(({ here }) => !here) ? 'Connecting…' : null;
}

/** What a call costs both ways together, "2.1 KB/s". */
export const costWords = ({ up, down }: { up: number; down: number }): string =>
  `${((up + down) / 1000).toFixed(1)} KB/s`;

/** How the others' pictures are laid out: across, and dots a side for each. */
export interface Layout {
  readonly across: number;
  /** 256 for one, large; 128 for more, side by side. */
  readonly side: 128 | 256;
}

export const layoutFor = (people: number): Layout =>
  people <= 1
    ? { across: 1, side: 256 }
    : people <= 4
    ? { across: 2, side: 128 }
    : { across: 3, side: 128 };

/** What `people` side by side take at twice their size, for a window that has room for it. */
export function doubled(people: number, gap: number): Size {
  const { across, side } = layoutFor(people);
  const down = Math.ceil(Math.max(1, people) / across);
  const taken = (count: number) => count * side * 2 + (count - 1) * gap;
  return { width: taken(across), height: taken(down) };
}

/** The largest layout for `people` in a room, on a phone: as many across as makes them largest. */
export function fitting(
  people: number,
  room: Size,
  gap: number
): { readonly across: number; readonly size: number } {
  let best = { across: 1, size: 0 };
  for (let across = 1; across <= Math.max(1, people); across++) {
    const down = Math.ceil(Math.max(1, people) / across);
    const size = Math.floor(
      Math.min(
        (room.width - gap * (across - 1)) / across,
        (room.height - gap * (down - 1)) / down
      )
    );
    if (size > best.size) best = { across, size };
  }
  return best;
}
