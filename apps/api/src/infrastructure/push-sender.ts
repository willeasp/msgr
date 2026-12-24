import webpush from 'web-push';
import type { PushSender } from '../application/ports.js';
import { pushFailed, pushGone } from '../domain/push.js';
import { err, ok } from '../domain/result.js';

const TIMEOUT_MS = 10_000;

/** Sends through browsers' push services, encrypted by `web-push` and signed with Msgr's VAPID keys. */
export function createWebPushSender(
  vapid: {
    readonly subject: string;
    readonly publicKey: string;
    readonly privateKey: string;
  },
  post: typeof fetch = fetch
): PushSender {
  return {
    async send({ endpoint, p256dh, auth }, { notification, unread }) {
      let request: webpush.RequestDetails;
      try {
        request = webpush.generateRequestDetails(
          { endpoint, keys: { p256dh, auth } },
          // What public/sw.js shows, and the number it puts on the app.
          JSON.stringify({ ...notification, unread }),
          {
            vapidDetails: vapid,
            // Held a day for a phone that's off, but a call only while it
            // rings; delivered at once when it's on.
            TTL: notification.ringsFor ?? 24 * 60 * 60,
            urgency: 'high',
          }
        );
      } catch (error) {
        // Its key is no key, so there's no browser to reach.
        if (codeOf(error) === 'ERR_CRYPTO_ECDH_INVALID_PUBLIC_KEY') {
          return err(pushGone());
        }
        throw error;
      }
      let response: Response;
      try {
        // Not by `web-push`, which reads the address with an older parser than
        // `PushSubscription.parse`'s, and finds another host in some.
        response = await post(endpoint, {
          method: 'POST',
          headers: request.headers,
          body: request.body,
          redirect: 'manual',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (error) {
        const { name, cause } = error as Error;
        return err(pushFailed(`no way there (${codeOf(cause) ?? name})`));
      }
      await response.body?.cancel();
      // The browser unsubscribed, or its subscription expired.
      if (response.status === 404 || response.status === 410)
        return err(pushGone());
      return response.ok
        ? ok('sent')
        : err(pushFailed(`its service answered ${response.status}`));
    },
  };
}

const codeOf = (error: unknown) =>
  (error as NodeJS.ErrnoException | undefined)?.code;

/** While push is off: nobody can subscribe, so there's nobody to send to. */
export const noPushSender: PushSender = { send: async () => ok('sent') };
