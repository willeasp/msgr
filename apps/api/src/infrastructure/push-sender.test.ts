import { describe, expect, it, vi } from 'vitest';
import webpush from 'web-push';
import { ChatId } from '../domain/chat.js';
import { pushFailed, pushGone, type PushSubscription } from '../domain/push.js';
import { err, ok } from '../domain/result.js';
import { fakeBrowser } from '../testing/harness.js';
import { createWebPushSender } from './push-sender.js';

describe('createWebPushSender', () => {
  const vapid = {
    subject: 'mailto:admin@example.com',
    ...webpush.generateVAPIDKeys(),
  };
  /** A browser whose key is one, unlike a fake one's. */
  const browser = {
    ...fakeBrowser('ada-phone'),
    p256dh: vapid.publicKey,
  } as PushSubscription;
  /** Sends to it, by way of a push service that answers like this. */
  const send = async (answer: () => Promise<Response>, to = browser) => {
    const post = vi.fn<typeof fetch>(answer);
    const outcome = await createWebPushSender(vapid, post).send(to, {
      notification: { title: 'Bob', body: 'hi', chatId: ChatId('d') },
      unread: 1,
    });
    return { outcome, asked: post.mock.calls };
  };
  const answering = (status: number) => async () =>
    new Response(null, { status });

  it('posts it, encrypted and signed, to the very address it was given', async () => {
    const { outcome, asked } = await send(answering(201));
    expect(outcome).toEqual(ok('sent'));
    expect(asked).toEqual([
      [
        browser.endpoint,
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'Content-Encoding': 'aes128gcm',
            Authorization: expect.stringMatching(/^vapid t=/),
            TTL: 86_400,
            Urgency: 'high',
          }),
          // Another address in the answer would be another host's to choose.
          redirect: 'manual',
        }),
      ],
    ]);
    expect(String(asked[0]?.[1]?.body)).not.toContain('Bob');
  });

  it('says which browsers are gone, or never were', async () => {
    for (const status of [404, 410]) {
      expect((await send(answering(status))).outcome).toEqual(err(pushGone()));
    }
    const { outcome, asked } = await send(answering(201), fakeBrowser('none'));
    expect(outcome).toEqual(err(pushGone()));
    expect(asked).toEqual([]);
  });

  it('says how a push failed, never where it was going', async () => {
    for (const status of [302, 403, 500]) {
      expect((await send(answering(status))).outcome).toEqual(
        err(pushFailed(`its service answered ${status}`))
      );
    }
    const lost = Object.assign(new Error('getaddrinfo ENOTFOUND ada.example'), {
      code: 'ENOTFOUND',
    });
    const failing = (error: Error) => () => Promise.reject(error);
    expect(
      (await send(failing(new TypeError('fetch failed', { cause: lost }))))
        .outcome
    ).toEqual(err(pushFailed('no way there (ENOTFOUND)')));
    expect(
      (await send(failing(new DOMException('Too late', 'TimeoutError'))))
        .outcome
    ).toEqual(err(pushFailed('no way there (TimeoutError)')));
  });
});
