import type { Brand } from './brand.js';
import { notFound, type NotFound } from './errors.js';
import { err, ok, type Result } from './result.js';
import type { UserId } from './user.js';

/**
 * The secret in a sign-in link: 128 random bits, base64url-encoded. Anything
 * else is a sign-in link that does not exist.
 */
export type SignInLinkCode = Brand<string, 'SignInLinkCode'>;
export const SignInLinkCode = {
  parse(raw: string): Result<SignInLinkCode, NotFound> {
    const code = raw.trim();
    return /^[A-Za-z0-9_-]{22}$/.test(code)
      ? ok(code as SignInLinkCode)
      : err(notFound('SignInLink'));
  },
};

/** A single-use way back in for someone who can't get at their email. */
export interface SignInLink {
  readonly code: SignInLinkCode;
  readonly userId: UserId;
  readonly expiresAt: Date;
}

/** Shorter than an invite's: whoever holds one can enter an account. */
export const LINK_LIFETIME_MS = 24 * 60 * 60 * 1000;

export const newSignInLink = (
  code: SignInLinkCode,
  userId: UserId,
  now: Date
): SignInLink => ({
  code,
  userId,
  expiresAt: new Date(now.getTime() + LINK_LIFETIME_MS),
});
