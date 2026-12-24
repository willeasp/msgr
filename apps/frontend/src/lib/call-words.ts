import type { CallState, Over } from './call';
import { fullSize, type Size } from './full-size';

/*
 * What a call says of itself on screen, and how its pictures are laid out.
 */

/** Why a call is over, or couldn't begin, for whoever didn't hang up themselves. */
export type Ending = Exclude<Over, 'left'> | 'failed';

/** Why, in words. */
export function overWords(over: Ending): string {
  switch (over) {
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

/** Whether calling again may go better. */
export const canCallAgain = (over: Ending): boolean =>
  over === 'lost' || over === 'failed' || over === 'unanswered';

/** Whether it still rings for somebody with nobody here to talk to meanwhile: it's heard, and said. */
export const isRinging = ({
  over,
  connected,
  people,
  ringing,
}: CallState): boolean =>
  !over && connected && people.length === 0 && ringing.length > 0;

/** What a call is waiting for, or null when it's just on. */
export function waitingWords(state: CallState | null): string | null {
  if (!state) return 'Calling…';
  if (state.over) return null;
  if (!state.connected) {
    return state.since === null && state.people.length === 0
      ? 'Calling…'
      : 'Reconnecting…';
  }
  if (isRinging(state)) return 'Ringing…';
  if (state.people.length === 0) return 'Waiting for others…';
  // One of two who's gone quiet is the whole call.
  return state.people.every(({ here }) => !here) ? 'Connecting…' : null;
}

/** What a call costs both ways together, "2.1 KB/s". */
export const costWords = ({ up, down }: { up: number; down: number }): string =>
  `${((up + down) / 1000).toFixed(1)} KB/s`;

/** How the others' pictures are laid out. */
export interface Layout {
  /** How many a row. */
  readonly across: number;
  /** CSS pixels a side. */
  readonly size: number;
  /** And dots: twice what the light has, where it's shown large. */
  readonly dots: 128 | 256;
}

const dotsFor = (size: number) => (size > 160 ? 256 : 128);

/** In a window as large as they need: one person large, more side by side, and all of it twice as large once it's zoomed. */
export function layoutFor(people: number, zoomed: boolean): Layout {
  const size = (people <= 1 ? 256 : 128) * (zoomed ? 2 : 1);
  const across = people <= 1 ? 1 : people <= 4 ? 2 : 3;
  return { across, size, dots: dotsFor(size) };
}

/** What `people` take once it's zoomed, for a window that has room for it. */
export function doubled(people: number, gap: number): Size {
  const { across, size } = layoutFor(people, true);
  const down = Math.ceil(Math.max(1, people) / across);
  const taken = (count: number) => count * size + (count - 1) * gap;
  return { width: taken(across), height: taken(down) };
}

/**
 * On a phone, as many a row as makes them largest in the room there is; and
 * each dot whole screen pixels, `perPixel` to a CSS one, when that loses little.
 */
export function fitting(
  people: number,
  room: Size,
  gap: number,
  perPixel: number
): Layout {
  let best = { across: 1, side: 0 };
  for (let across = 1; across <= Math.max(1, people); across++) {
    const down = Math.ceil(Math.max(1, people) / across);
    const side = Math.floor(
      Math.min(
        (room.width - gap * (across - 1)) / across,
        (room.height - gap * (down - 1)) / down
      )
    );
    if (side > best.side) best = { across, side };
  }
  const { across, side } = best;
  const dots = dotsFor(side);
  const { width: size } = fullSize(
    { width: dots, height: dots },
    { width: side, height: side },
    perPixel
  );
  return { across, size, dots };
}
