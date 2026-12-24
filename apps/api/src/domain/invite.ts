import type { Brand } from './brand.js';
import { notFound, type NotFound } from './errors.js';
import type { Mail } from './mail.js';
import { err, ok, type Result } from './result.js';
import { isSecret } from './secret.js';
import type { Email, UserId } from './user.js';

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
  /** The one email it lets in, when it was emailed there; `null` lets anyone in. */
  readonly email: Email | null;
  readonly expiresAt: Date;
}

/** Whether an invite would let in whoever has `email`. */
export const letsIn = (invite: Pick<Invite, 'email'>, email: Email): boolean =>
  invite.email === null || invite.email === email;

export const INVITE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

export const newInvite = (
  code: InviteCode,
  invitedBy: UserId | null,
  now: Date,
  email: Email | null = null
): Invite => ({
  code,
  invitedBy,
  email,
  expiresAt: new Date(now.getTime() + INVITE_LIFETIME_MS),
});

/**
 * A name as an email says it. People choose their own, and mail goes to
 * strangers: so on one line, for the subject, with nothing hidden, and nothing
 * a mail app would make a link of: "evil.example" is "evil example", and a
 * phone number goes.
 */
const plainName = (name: string): string =>
  name
    .replace(/\p{Cc}|\p{Bidi_Control}/gu, ' ')
    .replace(/[:/\\@\u3002\uff0e\uff61]|\.(?=\S)/g, ' ')
    .replace(/\+?\p{Nd}(?:[\s()+-]*\p{Nd}){4,}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Someone';

/** What an invite's link is emailed in, from whoever `name` is. */
export const inviteMail = (name: string, link: string): Mail => {
  const inviter = plainName(name);
  return {
    subject: `${inviter} invited you to Msgr`,
    text: `${inviter} invited you to Msgr, a small chat for friends. Open this link to join:

${link}

It works once, within a week, and only for this email. If you don't know who this is from, you needn't do anything.
`,
  };
};
