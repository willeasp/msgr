/** A message, as far as whether it's news goes. */
export interface Tidings {
  readonly sender: { readonly id: string };
  /** Set on the note a call leaves: whether the viewer missed the call. */
  readonly call?: { readonly missed: boolean } | null;
}

/**
 * Whether a message is something for the viewer to read, as the server has
 * it (domain/message.ts): what others wrote, and the note of a call they
 * missed. The one rule for what's counted unread, waits below in a history
 * and beeps.
 */
export const isNews = (
  { sender, call }: Tidings,
  viewerId: string | undefined
): boolean => (call ? call.missed : sender.id !== viewerId);
