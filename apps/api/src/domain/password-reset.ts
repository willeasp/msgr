import type { Brand } from './brand.js';
import { notFound, type NotFound } from './errors.js';
import { err, ok, type Result } from './result.js';
import type { UserId } from './user.js';

/**
 * The secret in a password reset's link: 128 random bits, base64url-encoded.
 * Anything else is a password reset that does not exist.
 */
export type ResetCode = Brand<string, 'ResetCode'>;
export const ResetCode = {
  parse(raw: string): Result<ResetCode, NotFound> {
    const code = raw.trim();
    return /^[A-Za-z0-9_-]{22}$/.test(code)
      ? ok(code as ResetCode)
      : err(notFound('PasswordReset'));
  },
};

/** A single-use way back in for someone who forgot their password. */
export interface PasswordReset {
  readonly code: ResetCode;
  readonly userId: UserId;
  readonly expiresAt: Date;
}

/** Shorter than an invite's: whoever holds one can take over an account. */
export const RESET_LIFETIME_MS = 24 * 60 * 60 * 1000;

export const newPasswordReset = (
  code: ResetCode,
  userId: UserId,
  now: Date
): PasswordReset => ({
  code,
  userId,
  expiresAt: new Date(now.getTime() + RESET_LIFETIME_MS),
});
