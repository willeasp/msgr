import { expect, test } from '@playwright/test';
import {
  anotherPerson,
  chatsWindow,
  chooseMenu,
  graphql,
  menuBar,
  newcomer,
  signInAs,
} from './support';

const SPENT = 'This link has been used or has expired.';

test('an admin sends a link to someone who forgot their password, and it signs them in with a new one', async ({
  page,
  browser,
  playwright,
}) => {
  // Grace is one of the e2e server's admins (ADMIN_EMAILS); Nora is new, so
  // that no seeded account's password changes.
  await signInAs(page.request, 'grace@example.com');
  const nora = await newcomer(playwright, page.request, 'Nora');
  const { me } = await graphql<{ me: { email: string } }>(
    nora,
    '{ me { email } }'
  );
  // Signed in elsewhere already, as whoever knows her old password might be.
  const elsewhere = await anotherPerson(browser);
  await elsewhere.context().addCookies((await nora.storageState()).cookies);
  await nora.dispose();
  await elsewhere.goto('/');
  await expect(chatsWindow(elsewhere)).toBeVisible();

  await page.goto('/');
  await chooseMenu(page, 'Special', 'Reset a Password…');
  const dialog = page.getByRole('dialog', { name: 'Reset a Password' });
  await dialog.getByLabel('Who forgot their password?').fill(me.email);
  // By keyboard: the Return that chooses her mustn't also press Done.
  await dialog.getByRole('button', { name: 'Nora' }).press('Enter');
  await expect(dialog.getByText(`(${me.email})`)).toBeVisible();
  const link = (await dialog.getByText('/reset/').textContent()) ?? '';

  const phone = await anotherPerson(browser);
  await phone.goto(link);
  await expect(
    phone.getByRole('heading', { name: 'Hello, Nora.' })
  ).toBeVisible();
  const field = phone.getByLabel('New password', { exact: true });
  await field.fill('a-fresh-start');
  await phone.getByRole('button', { name: 'Save and Sign In' }).click();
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
    phone.getByRole('menuitem', { name: 'Reset a Password…' })
  ).toBeHidden();

  // The link is spent, and the new password is the one that works.
  const stranger = await anotherPerson(browser);
  await stranger.goto(link);
  await expect(stranger.getByText(SPENT)).toBeVisible();
  await stranger.getByRole('button', { name: 'Sign In' }).click();
  await stranger.getByLabel('Email').fill(me.email);
  await stranger.getByLabel('Password').fill('a-fresh-start');
  await stranger.getByLabel('Password').press('Enter');
  await expect(chatsWindow(stranger)).toBeVisible();
});
