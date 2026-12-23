import { describe, expect, it, vi } from 'vitest';
import type { Email } from '../domain/user.js';
import { createResendMailer } from './mailer.js';

const ADA = 'ada@example.com' as Email;
const MAIL = { subject: 'Hello', text: 'There' };

function mailerAnswering(answer: () => Promise<Response>) {
  const ask = vi.fn<typeof fetch>(answer);
  const mailer = createResendMailer({
    apiKey: 're_secret',
    from: 'Msgr <msgr@example.com>',
    api: 'https://api.resend.com',
    fetch: ask,
  });
  return { ask, mailer };
}

describe('createResendMailer', () => {
  it('posts the mail to Resend, under its key', async () => {
    const { ask, mailer } = mailerAnswering(async () =>
      Response.json({ id: 'sent' })
    );

    await mailer.send(ADA, MAIL);

    const [url, request] = ask.mock.calls[0] ?? [];
    expect(String(url)).toBe('https://api.resend.com/emails');
    expect(request).toMatchObject({
      method: 'POST',
      headers: { authorization: 'Bearer re_secret' },
      redirect: 'error',
    });
    expect(JSON.parse(String(request?.body))).toEqual({
      from: 'Msgr <msgr@example.com>',
      to: 'ada@example.com',
      subject: 'Hello',
      text: 'There',
    });
  });

  it('says why Resend refused, without the key', async () => {
    const { mailer } = mailerAnswering(async () =>
      Response.json(
        { message: 'The example.com domain is not verified' },
        { status: 403 }
      )
    );

    const failure = await mailer.send(ADA, MAIL).catch(String);

    expect(failure).toContain('403');
    expect(failure).toContain('not verified');
    expect(failure).not.toContain('re_secret');
  });

  it('fails when Resend cannot be reached', async () => {
    const { mailer } = mailerAnswering(async () => {
      throw new TypeError('fetch failed');
    });

    await expect(mailer.send(ADA, MAIL)).rejects.toThrow('fetch failed');
  });
});
