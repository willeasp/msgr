import type { Mailer } from '../application/ports.js';

export interface ResendOptions {
  /** RESEND_API_KEY. Never logged. */
  readonly apiKey: string;
  /** Who mail comes from: `Msgr <msgr@example.com>`, at a domain Resend has verified. */
  readonly from: string;
  /** Resend's API; the e2e points it at a server of its own. */
  readonly api: string;
  /** How it's asked; tests pass their own. */
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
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
  timeoutMs = 10_000,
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
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        const reason = (await response.text()).slice(0, 500);
        throw new Error(`Resend answered ${response.status}: ${reason}`);
      }
      await response.body?.cancel();
    },
  };
}

/** Development's: prints what it would send, so signing in needs no mail service. */
export const consoleMailer: Mailer = {
  async send(to, { subject, text }) {
    console.log(`✉️  To ${to}: ${subject}\n\n${text.replace(/^/gm, '   ')}`);
  },
};
