import { inspect } from 'node:util';
import { describe, expect, it, vi } from 'vitest';
import { mailRefused } from '../domain/mail.js';
import { err } from '../domain/result.js';
import type { Email } from '../domain/user.js';
import { consoleMailer, createResendMailer } from './mailer.js';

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

  it('says why Resend refused, though not in the words that are sent on, and never the key', async () => {
    const { mailer } = mailerAnswering(async () =>
      Response.json(
        { message: 'The example.com domain is not verified' },
        { status: 403 }
      )
    );

    const failure = await mailer.send(ADA, MAIL).catch((error) => error);

    expect(failure).toMatchObject({
      message: 'Resend answered 403',
      reason: expect.stringContaining('not verified'),
    });
    expect(inspect(failure)).not.toContain('re_secret');
  });

  it('answers that an address was wrong, which is whoever typed it’s to put right', async () => {
    const message =
      'Invalid `to` field. The email address needs to follow the `email@example.com` or `Name <email@example.com>` format.';
    const { mailer } = mailerAnswering(async () =>
      Response.json(
        { statusCode: 422, name: 'validation_error', message },
        { status: 422 }
      )
    );

    expect(await mailer.send(ADA, MAIL)).toEqual(err(mailRefused()));
  });

  it('fails when Resend cannot be reached', async () => {
    const { mailer } = mailerAnswering(async () => {
      throw new TypeError('fetch failed');
    });

    await expect(mailer.send(ADA, MAIL)).rejects.toThrow('fetch failed');
  });
});

describe('consoleMailer', () => {
  it('prints the mail past the console, whose words are sent to Grafana', async () => {
    const print = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const log = vi.spyOn(console, 'log').mockReturnValue(undefined);

    await consoleMailer.send(ADA, MAIL);

    expect(print).toHaveBeenCalledWith(expect.stringContaining('There'));
    expect(log).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});
