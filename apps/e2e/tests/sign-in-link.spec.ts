import { expect, test } from '@playwright/test';
import {
  anotherPerson,
  chatsWindow,
  chooseMenu,
  graphql,
  menuBar,
  newcomer,
  signIn,
  signInByEmail,
} from './support';

const SPENT = 'This link has been used or has expired.';

test('an admin sends a link to someone who can’t get at their email, and it signs them in', async ({
  page,
  browser,
  playwright,
}) => {
  // Grace is one of the e2e server's admins (ADMIN_EMAILS); Nora is new, so
  // that no seeded account's sessions end.
  await signIn(page, 'grace@example.com');
  const nora = await newcomer(playwright, page.request, 'Nora');
  const { me } = await graphql<{ me: { email: string } }>(
    nora,
    '{ me { email } }'
  );
  // Signed in elsewhere already, as whoever has her old phone might be.
  const elsewhere = await anotherPerson(browser);
  await elsewhere.context().addCookies((await nora.storageState()).cookies);
  await nora.dispose();
  await elsewhere.goto('/');
  await expect(chatsWindow(elsewhere)).toBeVisible();

  await chooseMenu(page, 'Special', 'Send a Sign-In Link…');
  const dialog = page.getByRole('dialog', { name: 'Send a Sign-In Link' });
  await dialog.getByLabel('Who can’t sign in?').fill(me.email);
  // By keyboard: the Return that chooses her mustn't also press Done.
  await dialog.getByRole('button', { name: 'Nora' }).press('Enter');
  await expect(dialog.getByText(`(${me.email})`)).toBeVisible();
  const link = (await dialog.getByText('/reset/').textContent()) ?? '';

  const phone = await anotherPerson(browser);
  await phone.goto(link);
  await expect(
    phone.getByRole('heading', { name: 'Hello, Nora.' })
  ).toBeVisible();
  // Looking doesn't spend it, as a chat app's preview might.
  await phone.reload();
  await phone.getByRole('button', { name: 'Sign In' }).click();
  await expect(chatsWindow(phone)).toBeVisible();
  await expect(menuBar(phone).getByText('Nora')).toBeVisible();

  // Which signs her out elsewhere, there and then.
  await expect(elsewhere).toHaveURL(/\/login$/);

  // Nobody but an admin is offered it.
  await menuBar(phone)
    .getByRole('button', { name: 'Special', exact: true })
    .click();
  await expect(
    phone.getByRole('menuitem', { name: 'Alert Sound' })
  ).toBeVisible();
  await expect(
    phone.getByRole('menuitem', { name: 'Send a Sign-In Link…' })
  ).toBeHidden();

  // The link is spent; a code by email works as ever.
  const stranger = await anotherPerson(browser);
  await stranger.goto(link);
  await expect(stranger.getByText(SPENT)).toBeVisible();
  await stranger.getByRole('button', { name: 'Sign In' }).click();
  // Her second: the first let her join.
  await signInByEmail(stranger, me.email, 2);
});
