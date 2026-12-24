/**
 * What a message has attached, by its kind. The API gives each kind a field
 * of its own, null but for one: read them through here, so only code that
 * treats the kinds differently names them.
 */
export type Attached<P, M, S> =
  | { readonly kind: 'picture'; readonly picture: P }
  | { readonly kind: 'movie'; readonly movie: M }
  | { readonly kind: 'sound'; readonly sound: S };

/** The fields a message comes with. */
export interface AttachedFields<P, M, S> {
  readonly picture?: P | null;
  readonly movie?: M | null;
  readonly sound?: S | null;
}

/** What it has attached; null for words alone. */
export function attachedTo<P, M, S>({
  picture,
  movie,
  sound,
}: AttachedFields<P, M, S>): Attached<P, M, S> | null {
  if (picture) return { kind: 'picture', picture };
  if (movie) return { kind: 'movie', movie };
  if (sound) return { kind: 'sound', sound };
  return null;
}
