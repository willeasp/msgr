import { devices, expect, type Locator } from '@playwright/test';
import { chatWindow, joinChannel, newcomer } from '../tests/support';
import { test } from './session';

/*
 * A call on a phone (ADR 0020): it fills the screen, Back puts it away while
 * it goes on, and the menu bar brings it back.
 */

const box = async (locator: Locator) => {
  const found = await locator.boundingBox();
  if (!found) throw new Error(`${locator} has no box`);
  return found;
};

test('a call fills the screen, is put away and brought back, and flips the camera', async ({
  page,
  browser,
  playwright,
}) => {
  const name = `call-${test.info().project.name}-${Date.now().toString(36)}`;
  const chatId = await joinChannel(page, name);
  const request = await newcomer(playwright, page.request, 'Quin');
  const context = await browser.newContext({
    ...devices['Desktop Chrome'],
    baseURL: test.info().project.use.baseURL,
  });
  await context.addCookies((await request.storageState()).cookies);
  const quin = await context.newPage();
  await joinChannel(quin, name);
  await Promise.all([page, quin].map((at) => at.goto(`/${chatId}`)));

  const chat = chatWindow(page, `#${name}`);
  await chat.getByRole('button', { name: 'Call…' }).tap();
  await page.getByRole('button', { name: 'Call', exact: true }).tap();
  const call = page.getByRole('dialog', { name: `Call: #${name}` });
  await expect(call).toBeVisible();
  const { width, height } = await box(page.locator('html'));
  expect(await call.boundingBox()).toMatchObject({ x: 0, y: 0, width, height });

  await quin.getByRole('button', { name: 'Join' }).click();
  const theirs = call.getByRole('figure', { name: 'Quin', exact: true });
  await expect(theirs.locator('canvas')).toBeVisible();
  // As large as the screen allows, square, and none of it cut off.
  const shown = await box(theirs);
  expect(shown.width).toBeCloseTo(shown.height, 0);
  expect(shown.width).toBeGreaterThan(width * 0.6);
  expect(shown.x + shown.width).toBeLessThanOrEqual(width);
  // Every control beside our own picture, on the screen.
  const ours = await box(call.getByRole('figure', { name: 'You' }));
  for (const control of ['Mute', 'Camera', 'Flip', 'Hang Up']) {
    const at = await box(call.getByRole('button', { name: control }));
    expect(at.x).toBeGreaterThan(ours.x + ours.width);
    expect(at.y + at.height).toBeLessThanOrEqual(height);
  }
  await call.getByRole('button', { name: 'Flip' }).tap();
  await expect(
    call.getByRole('figure', { name: 'You' }).locator('canvas')
  ).toBeVisible();

  await call.getByRole('button', { name: 'Back' }).tap();
  await expect(call).toBeHidden();
  await expect(chat.getByRole('group', { name: 'Call' })).toContainText(
    'You’re in a call here.'
  );
  // It goes on: they still see us.
  await expect(
    quin.getByRole('figure', { name: /^(Frank Moss|Grace Hall)$/ })
  ).toBeVisible();
  await page.getByRole('button', { name: 'Return to Call' }).tap();
  await expect(theirs.locator('canvas')).toBeVisible();
  await call.getByRole('button', { name: 'Hang Up' }).tap();
  await expect(call).toBeHidden();
  await context.close();
});
