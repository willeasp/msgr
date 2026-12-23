import { expect, test } from '@playwright/test';
import {
  anotherPerson,
  chooseMenu,
  graphql,
  menuBar,
  newcomer,
  signIn,
  signInByEmail,
} from './support';

test('an admin gives someone whose email is wrong another, and their codes go there', async ({
  page,
  browser,
  playwright,
}) => {
  // Grace is one of the e2e server's admins (ADMIN_EMAILS).
  await signIn(page, 'grace@example.com');
  const nora = await newcomer(playwright, page.request, 'Nora');
  const { me } = await graphql<{ me: { email: string } }>(
    nora,
    '{ me { email } }'
  );

  await chooseMenu(page, 'Special', 'Change an Email…');
  const dialog = page.getByRole('dialog', { name: 'Change an Email' });
  await dialog.getByLabel('Whose email is wrong?').fill(me.email);
  await dialog.getByRole('button', { name: 'Nora' }).click();
  await expect(
    dialog.getByText(`Codes for Nora go to ${me.email}.`)
  ).toBeVisible();

  const email = dialog.getByLabel('New email');
  await expect(email).toBeFocused();
  await email.fill('grace@example.com');
  await email.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText(
    'Someone else has this email'
  );
  const real = `real-${me.email}`;
  await email.fill(real);
  await dialog.getByRole('button', { name: 'Change', exact: true }).click();
  await expect(
    dialog.getByText(`Codes for Nora now go to ${real}.`)
  ).toBeVisible();

  // She's still signed in where she was, and can sign in somewhere new.
  expect(await graphql(nora, '{ me { email } }')).toEqual({
    me: { email: real },
  });
  const phone = await anotherPerson(browser);
  await phone.goto('/login');
  await signInByEmail(phone, real);
  await expect(menuBar(phone).getByText('Nora')).toBeVisible();
});
