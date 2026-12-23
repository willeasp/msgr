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
  await nora.dispose();

  await page.goto('/');
  await chooseMenu(page, 'Special', 'Reset a Password…');
  const dialog = page.getByRole('dialog', { name: 'Reset a Password' });
  await dialog.getByLabel('Who forgot their password?').fill(me.email);
  await dialog.getByText('Nora', { exact: true }).click();
  const link = (await dialog.getByText('/reset/').textContent()) ?? '';

  const phone = await anotherPerson(browser);
  await phone.goto(link);
  await expect(
    phone.getByRole('heading', { name: 'Hello, Nora.' })
  ).toBeVisible();
  await phone.getByLabel('New password', { exact: true }).fill('a-fresh-start');
  await phone.getByRole('button', { name: 'Save and Sign In' }).click();
  await expect(chatsWindow(phone)).toBeVisible();
  await expect(menuBar(phone).getByText('Nora')).toBeVisible();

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
