import type { Mailer } from '../application/ports.js';
import { invalidInput } from '../domain/errors.js';
import { err, ok } from '../domain/result.js';

export interface ResendOptions {
  /** RESEND_API_KEY. Never logged. */
  readonly apiKey: string;
  /** Who mail comes from: `Msgr <msgr@example.com>`, at a domain Resend has verified. */
  readonly from: string;
  /** Resend's API; the e2e points it at a server of its own. */
  readonly api: string;
  /** How it's asked; tests pass their own. */
  readonly fetch?: typeof fetch;
}

/**
 * Sends mail through Resend's HTTP API. Render's free plan closes the ports
 * SMTP needs, so mail can't leave it any other way.
 */
export function createResendMailer({
  apiKey,
  from,
  api,
  fetch: ask = fetch,
}: ResendOptions): Mailer {
  return {
    async send(to, { subject, text }) {
      const response = await ask(new URL('/emails', api), {
        method: 'POST',
        headers: {
          authorization: `Bearer ${apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ from, to, subject, text }),
        // The key goes nowhere but where it's meant to.
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        const reason = (await response.text()).slice(0, 500);
        // Its rules for an address are stricter than `Email`'s: `ada@example`.
        if (response.status === 422 && reason.includes('`to`')) {
          return err(invalidInput('email', 'Must be a valid email address'));
        }
        // Its words stay in the host's log: they might quote the mail.
        throw Object.assign(new Error(`Resend answered ${response.status}`), {
          reason,
        });
      }
      await response.body?.cancel();
      return ok('sent');
    },
  };
}

/**
 * Development's: prints what it would send, so signing in needs no mail
 * service. Not by `console`, whose words are sent to Grafana when it's on.
 */
export const consoleMailer: Mailer = {
  async send(to, { subject, text }) {
    process.stdout.write(
      `✉️  To ${to}: ${subject}\n\n${text.replace(/^/gm, '   ')}\n`
    );
    return ok('sent');
  },
};
