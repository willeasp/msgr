import { test as base } from '@playwright/test';
import { sessionCookies } from '../tests/support';

/*
 * Each phone is someone of its own, the other's someone else, signed in as
 * their page opens.
 */

const PEOPLE = {
  iphone: { email: 'frank@example.com', name: 'Frank Moss' },
  pixel: { email: 'grace@example.com', name: 'Grace Hall' },
};
type Phone = keyof typeof PEOPLE;
export const me = () => PEOPLE[test.info().project.name as Phone];
export const them = () =>
  PEOPLE[test.info().project.name === 'iphone' ? 'pixel' : 'iphone'];

export const test = base.extend({
  context: async ({ context }, use) => {
    await context.addCookies(await sessionCookies(me().email));
    await use(context);
  },
});
