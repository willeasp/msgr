import type { Brand } from './brand.js';
import { invalidInput, type InvalidInput } from './errors.js';
import type { Mail } from './mail.js';
import { err, ok, type Result } from './result.js';
import { isSecret } from './secret.js';
import type { Email } from './user.js';

/**
 * Names one request for a code: a secret told only to the browser that asked.
 * Without it the emailed code is no use to anyone.
 */
export type CodeRequestId = Brand<string, 'CodeRequestId'>;
export const CodeRequestId = {
  parse(raw: string): Result<CodeRequestId, InvalidInput> {
    return isSecret(raw) ? ok(raw as CodeRequestId) : err(wrongCode());
  },
};

/**
 * Six digits, emailed to an address: whoever types them reads its mail. Few
 * enough to type off another screen, so what may be tried is few too (ADR 0021).
 */
export type EmailCode = Brand<string, 'EmailCode'>;
export const EmailCode = {
  LENGTH: 6,
  parse(raw: string): Result<EmailCode, InvalidInput> {
    const code = raw.replace(/\s/g, '');
    return code.length === EmailCode.LENGTH && /^[0-9]+$/.test(code)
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

/**
 * How many tries an email's requests may give in a day, all together. Each new
 * code gives five more, so without this someone could go on asking and guessing.
 */
const EMAIL_TRIES = 30;
/** A request's tries stop counting a day after it expires: once that's before this. */
export const triesCountSince = (now: Date) =>
  new Date(now.getTime() - 24 * 60 * 60 * 1000);
/**
 * Whether an email's requests, a new one among them, give no more tries than it
 * may have. One that's still good gives all of its, since they may yet be used;
 * an expired one only those that were.
 */
export const withinTries = (
  requests: readonly { readonly triesLeft: number; readonly expiresAt: Date }[],
  now: Date
): boolean =>
  requests.reduce(
    (given, { triesLeft, expiresAt }) =>
      given + (now < expiresAt ? CODE_TRIES : CODE_TRIES - triesLeft),
    0
  ) <= EMAIL_TRIES;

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
