import { expect, test } from '@playwright/test';
import {
  anotherPerson,
  chatsWindow,
  chatWindow,
  chooseMenu,
  joinByEmail,
  emailedCode,
  mailTo,
  signIn,
} from './support';

const SPENT = 'This invite has been used or has expired.';

test('a used invite link takes whoever joined back to their chats, and tells anyone else', async ({
  page,
  browser,
}) => {
  await signIn(page, 'alice@example.com');
  await chooseMenu(page, 'File', 'Invite a Friend…');
  const link = await page.getByText('/invite/').textContent();

  const newcomer = await anotherPerson(browser);
  await newcomer.goto(link ?? '');
  await joinByEmail(
    newcomer,
    'Erin Newcomer',
    `erin-${Date.now()}@example.com`
  );
  await expect(chatWindow(newcomer, 'Alice Johnson')).toBeVisible();

  await newcomer.goto(link ?? '');

  await expect(newcomer).toHaveURL(/\/$/);
  await expect(chatsWindow(newcomer)).toBeVisible();

  const stranger = await anotherPerson(browser);
  await stranger.goto(link ?? '');
  await expect(stranger.getByText(SPENT)).toBeVisible();
  await expect(stranger.getByLabel('Name')).toBeHidden();
});

test('Msgr emails an invite to someone new, who joins from it with that email', async ({
  page,
  browser,
}) => {
  const email = `rosa-${Date.now()}@example.com`;
  await signIn(page, 'alice@example.com');
  await chooseMenu(page, 'File', 'Invite a Friend…');
  const dialog = page.getByRole('dialog', { name: 'Invite a Friend' });
  const to = dialog.getByLabel('Or email one to');

  await to.fill('bob@example.com');
  await to.press('Enter');
  await expect(dialog.getByRole('alert')).toHaveText(
    'Bob Smith is here already, with this email'
  );

  await to.fill(email);
  await dialog.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(
    dialog.getByText(`Emailed an invite to ${email}.`)
  ).toBeVisible();

  const [mail] = await mailTo(email);
  expect(mail?.subject).toBe('Alice Johnson invited you to Msgr');
  const link = /^http\S+$/m.exec(mail?.text ?? '')?.[0] ?? '';
  const rosa = await anotherPerson(browser);
  await rosa.goto(link);
  await expect(rosa.getByLabel('Email')).toHaveValue(email);
  await expect(rosa.getByLabel('Email')).not.toBeEditable();
  const code = await emailedCode(email, async () => {
    await rosa.getByLabel('Name').fill('Rosa');
    await rosa.getByLabel('Name').press('Enter');
  });
  await rosa.getByLabel('Code').fill(code);
  await expect(chatWindow(rosa, 'Alice Johnson')).toBeVisible();
});

test('a made-up invite link looks spent, and offers a way to sign in', async ({
  page,
}) => {
  await page.goto('/invite/made-up');
  await expect(page.getByText(SPENT)).toBeVisible();

  await page.getByRole('button', { name: 'Sign In' }).click();

  await expect(page).toHaveURL(/\/login$/);
});
