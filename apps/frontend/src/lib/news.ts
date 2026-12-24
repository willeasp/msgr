/** A message, as far as whether it's news goes. */
export interface Tidings {
  readonly sender: { readonly id: string };
  /** Set on the note a call leaves: whether the viewer missed the call. */
  readonly call?: { readonly missed: boolean } | null;
}

/*
 * Whose a message is, and whom it's news to, as the server has it
 * (domain/message.ts). A call's note is nobody's writing, though it's posted
 * as whoever started the call.
 */

/** Whether the viewer wrote it, and so had read all before it. */
export const isWrittenBy = (
  { sender, call }: Tidings,
  viewerId: string | undefined
): boolean => !call && sender.id === viewerId;

/**
 * Whether it's something for the viewer to read: what others wrote, and the
 * note of a call they missed. The one rule for what's counted unread, waits
 * below in a history and beeps.
 */
export const isNews = (
  message: Tidings,
  viewerId: string | undefined
): boolean =>
  message.call ? message.call.missed : !isWrittenBy(message, viewerId);
