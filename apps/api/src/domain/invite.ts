import type { Brand } from './brand.js';
import { notFound, type NotFound } from './errors.js';
import type { Mail } from './mail.js';
import { err, ok, type Result } from './result.js';
import { isSecret } from './secret.js';
import type { UserId } from './user.js';

/** The secret in an invite link. Anything else is an invite that does not exist. */
export type InviteCode = Brand<string, 'InviteCode'>;
export const InviteCode = {
  parse(raw: string): Result<InviteCode, NotFound> {
    const code = raw.trim();
    return isSecret(code) ? ok(code as InviteCode) : err(notFound('Invite'));
  },
};

/** A single-use way in for someone new. */
export interface Invite {
  readonly code: InviteCode;
  /** `null` for the first invites, made from the command line. */
  readonly invitedBy: UserId | null;
  readonly expiresAt: Date;
}

export const INVITE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

export const newInvite = (
  code: InviteCode,
  invitedBy: UserId | null,
  now: Date
): Invite => ({
  code,
  invitedBy,
  expiresAt: new Date(now.getTime() + INVITE_LIFETIME_MS),
});

/** What an invite's link is emailed in, from whoever `name` is. */
export const inviteMail = (name: string, link: string): Mail => {
  // On one line, whatever they call themselves: it's in the subject.
  const inviter = name.replace(/\s+/g, ' ');
  return {
    subject: `${inviter} invited you to Msgr`,
    text: `${inviter} invited you to Msgr, a small chat for friends. Open this link to join:

${link}

It works once, within a week of being made. If you don't know who this is from, you needn't do anything.
`,
  };
};
