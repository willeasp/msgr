import type { Brand } from './brand.js';
import { invalidInput, type InvalidInput } from './errors.js';
import { err, ok, type Result } from './result.js';
import type { Email } from './user.js';

/**
 * Names one request for a code: 128 random bits, base64url-encoded, told only
 * to the browser that asked. Without it the emailed code is no use to anyone.
 */
export type CodeRequestId = Brand<string, 'CodeRequestId'>;
export const CodeRequestId = {
  parse(raw: string): Result<CodeRequestId, InvalidInput> {
    return /^[A-Za-z0-9_-]{22}$/.test(raw)
      ? ok(raw as CodeRequestId)
      : err(wrongCode());
  },
};

/**
 * Eight digits, emailed to an address: whoever types them reads its mail.
 * Eight rather than six, so the few tries each gets are hopeless guesses
 * however long someone keeps at it (ADR 0020).
 */
export type EmailCode = Brand<string, 'EmailCode'>;
export const EmailCode = {
  LENGTH: 8,
  parse(raw: string): Result<EmailCode, InvalidInput> {
    const code = raw.replace(/\s/g, '');
    return /^[0-9]{8}$/.test(code)
      ? ok(code as EmailCode)
      : err(invalidInput('code', `A code is ${EmailCode.LENGTH} digits`));
  },
};

/** One browser's wait to prove that an email is its person's. */
export interface CodeRequest {
  readonly id: CodeRequestId;
  readonly email: Email;
  readonly code: EmailCode;
  readonly expiresAt: Date;
}

/** Long enough for a slow mail server, and for finding the mail among the spam. */
export const CODE_LIFETIME_MS = 15 * 60 * 1000;
/** How many codes may be tried on one request; after that not even the right one works. */
export const CODE_TRIES = 5;

export const newCodeRequest = (
  secrets: Pick<CodeRequest, 'id' | 'code'>,
  email: Email,
  now: Date
): CodeRequest => ({
  ...secrets,
  email,
  expiresAt: new Date(now.getTime() + CODE_LIFETIME_MS),
});

/** Wrong, used, tried too often, expired and made-up look the same. */
export const wrongCode = (): InvalidInput =>
  invalidInput(
    'code',
    'That code is wrong or too old. Check it, or send a new one.'
  );

/** An email's words. Plain text: nothing in it to track, escape or draw wrong. */
export interface Mail {
  readonly subject: string;
  readonly text: string;
}

/** What a code arrives in: first in the subject, to be read off a phone's lock screen. */
export const codeMail = (code: EmailCode): Mail => ({
  subject: `${code} is your code for Msgr`,
  text: `Your code for Msgr:

${code}

Type it where you asked for it. It works for ${
    CODE_LIFETIME_MS / 60_000
  } minutes.

Give it to nobody: Msgr never asks for it anywhere else. If you didn't ask for a code, you needn't do anything. Nobody gets in without it.
`,
});
