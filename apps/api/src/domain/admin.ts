import type { Brand } from './brand.js';
import type { Invite } from './invite.js';
import type { Email, User } from './user.js';

/**
 * A user whose email is on the server's list of admins (`ADMIN_EMAILS`): they
 * may see the admin page, and make anyone a sign-in link, so enter any account.
 * Minted only by `Admin.admit`.
 */
export type Admin = Brand<User, 'Admin'>;
export const Admin = {
  /** The user as an admin if their email is on the list; null for everyone else. */
  admit(user: User, admins: readonly Email[]): Admin | null {
    return admins.includes(user.email) ? (user as Admin) : null;
  },
  /**
   * Whether an invite may sign this email up without proof that it's theirs,
   * as the deprecated `signUp` does. An admin's needs one from the command
   * line, sent by nobody, or anyone invited could claim it before they do.
   * `join` proves the email instead, so it takes any invite.
   */
  mayJoin(
    email: Email,
    invite: Pick<Invite, 'invitedBy'>,
    admins: readonly Email[]
  ): boolean {
    return invite.invitedBy === null || !admins.includes(email);
  },
};
