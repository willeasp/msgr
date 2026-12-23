import { expect, test } from '@playwright/test';
import { chooseMenu, emailedCode, menuBar, signInByEmail } from './support';

/*
 * Signing in by a code: an email, then the eight digits sent there. Each
 * address gets only a few an hour, so each test has someone of its own.
 */

const WRONG = /^That code is wrong or too old/;

test('Return asks for a code, and its last digit signs you in', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);

  await signInByEmail(page, 'test@example.com');

  await expect(page).toHaveURL(/\/$/);
  await expect(menuBar(page)).toContainText('Test User');
});

test('logging out and in as someone else shows them, not the person before', async ({
  page,
}) => {
  await page.goto('/');
  await signInByEmail(page, 'charlie@example.com');
  await expect(menuBar(page)).toContainText('Charlie Brown');

  await chooseMenu(page, 'File', 'Log Out');
  await expect(page).toHaveURL(/\/login$/);
  await signInByEmail(page, 'diana@example.com');

  await expect(menuBar(page)).toContainText('Diana Prince');
  await expect(menuBar(page)).not.toContainText('Charlie Brown');
});

test('a wrong code can be put right, and a new one asked for, which alone works', async ({
  page,
}) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('alice@example.com');
  await page.getByRole('button', { name: 'Email Me a Code' }).click();
  const code = page.getByLabel('Code');
  const first = await emailedCode('alice@example.com');
  // Any but the right one.
  await code.fill(first === '12345678' ? '87654321' : '12345678');

  await expect(page.getByRole('alert')).toContainText(WRONG);
  await expect(code).toHaveValue('');
  await expect(code).toBeFocused();

  await page.getByRole('button', { name: 'New Code' }).click();
  await expect(page.getByText('Only the newest one works.')).toBeVisible();
  const second = await emailedCode('alice@example.com', 2);
  await code.fill(first);
  await expect(page.getByRole('alert')).toContainText(WRONG);
  // As a phone's paste may space it.
  await code.fill(`${second.slice(0, 4)} ${second.slice(4)}`);

  await expect(menuBar(page)).toContainText('Alice Johnson');
});

test('a code that never reached the server waits to be sent again', async ({
  page,
  context,
}) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('erin@example.com');
  await page.getByLabel('Email').press('Enter');
  const code = await emailedCode('erin@example.com');
  await expect(page.getByLabel('Code')).toBeVisible();

  await context.setOffline(true);
  await page.getByLabel('Code').fill(code);
  await expect(page.getByRole('alert')).toContainText('Could not reach Msgr');
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Sign In' }).click();

  await expect(menuBar(page)).toContainText('Erin Ellis');
});

test('an app started again after reading the email still waits for its code', async ({
  page,
  context,
}) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('bob@example.com');
  await page.getByLabel('Email').press('Enter');
  const code = await emailedCode('bob@example.com');

  await page.close();
  const again = await context.newPage();
  await again.goto('/');
  await again.getByLabel('Code').fill(code);

  await expect(menuBar(again)).toContainText('Bob Smith');
});

test('an address nobody has looks the same, and can be put right', async ({
  page,
}) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('nobody@example.com');
  await page.getByLabel('Email').press('Enter');

  await expect(
    page.getByText('If nobody@example.com has joined, a code is on its way')
  ).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByLabel('Email')).toBeFocused();
  await expect(page.getByLabel('Email')).toHaveValue('nobody@example.com');
  // By now it would have come.
  await emailedCode('nobody@example.com', 0);
});
