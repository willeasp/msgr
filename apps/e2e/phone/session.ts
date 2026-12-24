import { test as base, type APIRequestContext } from '@playwright/test';
import { signInAs } from '../tests/support';

/*
 * Each phone is someone of its own, the other's someone else, signed in once
 * for all its tests, so logins stay few under the throttle.
 */

const PEOPLE = {
  iphone: { email: 'frank@example.com', name: 'Frank Moss' },
  pixel: { email: 'grace@example.com', name: 'Grace Hall' },
};
type Phone = keyof typeof PEOPLE;
export const me = () => PEOPLE[test.info().project.name as Phone];
export const them = () =>
  PEOPLE[test.info().project.name === 'iphone' ? 'pixel' : 'iphone'];

type Cookies = Awaited<
  ReturnType<APIRequestContext['storageState']>
>['cookies'];

export const test = base.extend<object, { session: Cookies }>({
  session: [
    async ({ playwright }, use, worker) => {
      const request = await playwright.request.newContext({
        baseURL: worker.project.use.baseURL,
      });
      await signInAs(request, PEOPLE[worker.project.name as Phone].email);
      const { cookies } = await request.storageState();
      await request.dispose();
      await use(cookies);
    },
    { scope: 'worker' },
  ],
  context: async ({ context, session }, use) => {
    await context.addCookies(session);
    await use(context);
  },
});
