import { MOVIE_FPS } from '@msgr/media';
import { attachedTo, type Attached, type AttachedFields } from './attached';
import { secondsOf } from './sound';
import { capital } from './words';

interface Size {
  readonly width: number;
  readonly height: number;
}
interface Length {
  readonly frames: number;
}

/** What Get Info needs to know of a message's body. */
export interface Body extends AttachedFields<Size, Size & Length, Length> {
  readonly content?: string | null;
}

/** What it shows at the top, as Finder shows a file's name. */
export function messageName(message: Body): string {
  const line = message.content?.split('\n')[0]?.trim();
  if (line) {
    const letters = [...line];
    const name =
      letters.length > 32
        ? `${letters.slice(0, 31).join('').trimEnd()}…`
        : line;
    return `“${name}”`;
  }
  return capital(attachedTo(message)?.kind ?? 'message');
}

/** "Text", "Picture", "Movie", "Sound", or "Text with a picture" and so on. */
export function messageKind(message: Body): string {
  const kind = attachedTo(message)?.kind;
  if (!kind) return 'Text';
  return message.content ? `Text with a ${kind}` : capital(kind);
}

const tenths = (n: number) => Math.round(n * 10) / 10;
const pixels = ({ width, height }: Size) => `${width} × ${height} pixels`;
const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/**
 * "42 characters; 256 × 160 pixels", a movie's frames and how long it runs,
 * or how long a sound runs.
 */
export function messageSize(message: Body): string {
  const attached = attachedTo(message);
  return [
    message.content && plural([...message.content].length, 'character'),
    attached && attachedSize(attached),
  ]
    .filter(Boolean)
    .join('; ');
}

function attachedSize(attached: Attached<Size, Size & Length, Length>): string {
  switch (attached.kind) {
    case 'picture':
      return pixels(attached.picture);
    case 'movie': {
      const { frames } = attached.movie;
      const seconds = plural(tenths(frames / MOVIE_FPS), 'second');
      return `${pixels(attached.movie)}, ${plural(frames, 'frame')}${
        frames === 1 ? '' : `, ${seconds}`
      }`;
    }
    case 'sound':
      return plural(tenths(secondsOf(attached.sound.frames)), 'second');
  }
}

/**
 * Where it was sent, as `viewerId` sees it: "#general", "Team", "Your chat
 * with Ana", or "Your notes" in their chat with themselves.
 */
export function chatPlace(
  chat: {
    readonly kind: 'DIRECT' | 'GROUP' | 'CHANNEL';
    readonly title: string;
    readonly counterpart?: { readonly id: string } | null;
  },
  viewerId?: string
): string {
  if (chat.kind !== 'DIRECT') return chat.title;
  return viewerId !== undefined && chat.counterpart?.id === viewerId
    ? 'Your notes'
    : `Your chat with ${chat.title}`;
}

/** Someone a message was for, and when they read it; null until they have. */
export interface Reader<P> {
  readonly person: P;
  readonly at: string | null;
}

/**
 * Everyone a message was for: whoever has read it, first first, then the
 * participants who haven't yet. Never its sender.
 */
export function readers<P extends { readonly id: string }>({
  senderId,
  participants,
  readBy,
}: {
  readonly senderId: string;
  readonly participants: readonly P[];
  readonly readBy: readonly { readonly reader: P; readonly at: string }[];
}): Reader<P>[] {
  const read = readBy
    .filter(({ reader }) => reader.id !== senderId)
    .map(({ reader, at }) => ({ person: reader, at }));
  const unread = participants
    .filter(
      ({ id }) => id !== senderId && !read.some((r) => r.person.id === id)
    )
    .map((person) => ({ person, at: null }));
  return [...read, ...unread];
}
