import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from '@playwright/test';
import {
  box,
  chatsWindow,
  chatWindow,
  chooseMenu,
  feedListening,
  joinChannel,
  signInAs,
  someoneNew,
} from './support';

/*
 * Video calls (ADR 0020), between browsers with Chromium's pretend camera, a
 * pie filling up under a clock, and its microphone, which beeps. One sees
 * the other once ink from their camera is on the canvas, and hears them once
 * their picture's frame says they're talking.
 */

const call = (page: Page, title: string) =>
  page.getByRole('region', { name: `Call: ${title}`, exact: true });
/** Someone's picture in the call, by who it says it is: "Ivy", "Ivy, muted". */
const picture = (page: Page, name: string) =>
  page.getByRole('figure', { name, exact: true });

/** Their camera's picture is there: both ink and paper, and it changes. */
async function sees(page: Page, name: string) {
  const canvas = picture(page, name).locator('canvas');
  await expect(canvas).toBeVisible();
  const drawn = () =>
    canvas.evaluate((element: HTMLCanvasElement) => {
      const { width, height } = element;
      const context = element.getContext('2d');
      const data = context?.getImageData(0, 0, width, height).data ?? [];
      const colours = new Set<string>();
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) {
        colours.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
        sum = (sum * 31 + data[i]) | 0;
      }
      return { colours: colours.size, sum };
    });
  const { colours, sum } = await drawn();
  expect(colours).toBe(2);
  await expect.poll(async () => (await drawn()).sum).not.toBe(sum);
}

const hears = (page: Page, name: string) =>
  expect(picture(page, name)).toHaveAttribute('data-talking', '');

/** Calls whoever's chat is open, as a person would. */
async function calls(page: Page) {
  await page.getByRole('button', { name: 'Call…' }).click();
  await page.getByRole('button', { name: 'Call', exact: true }).click();
}

/** Both on the desktop, their feeds listening, with their chat open on the caller's. */
async function ready(caller: Page, other: Page, name: string) {
  const listening = [caller, other].map(feedListening);
  await Promise.all([caller.goto('/'), other.goto('/')]);
  await Promise.all(listening);
  await chatsWindow(caller).getByRole('link', { name }).click();
}

/** Something that waits until it's let go. */
function held() {
  let letGo = () => undefined as void;
  const wait = new Promise<void>((resolve) => (letGo = resolve));
  return { wait, letGo };
}

const incoming = (page: Page) =>
  page.getByRole('alert').filter({ hasText: 'is calling' });

// Frank calls in every test, signed in once for them all: logins are few.
let session: Awaited<ReturnType<APIRequestContext['storageState']>>['cookies'];
test.beforeAll(async ({ playwright }) => {
  const request = await playwright.request.newContext({
    baseURL: test.info().project.use.baseURL,
  });
  await signInAs(request, 'frank@example.com');
  session = (await request.storageState()).cookies;
  await request.dispose();
});
test.beforeEach(({ context }) => context.addCookies(session));

test('two people call, see and hear each other, and hang up', async ({
  page,
  browser,
  playwright,
}) => {
  const ivy = await someoneNew({ browser, playwright }, page, 'Ivy');
  await ready(page, ivy, 'Ivy');
  await calls(page);
  await expect(call(page, 'Ivy').getByRole('status')).toHaveText('Ringing…');

  await expect(incoming(ivy)).toContainText('Frank Moss is calling.');
  await ivy.getByRole('button', { name: 'Answer' }).click();
  await expect(incoming(ivy)).toBeHidden();
  await expect(chatWindow(ivy, 'Frank Moss')).toBeVisible();
  await Promise.all([sees(page, 'Ivy'), sees(ivy, 'Frank Moss')]);
  await Promise.all([hears(page, 'Ivy'), hears(ivy, 'Frank Moss')]);

  // What each does shows on the other's screen.
  await page.getByRole('button', { name: 'Mute' }).click();
  await expect(picture(ivy, 'Frank Moss, muted')).toBeVisible();
  await page.getByRole('button', { name: 'Camera' }).click();
  await expect(picture(ivy, 'Frank Moss, muted, camera off')).toBeVisible();
  await page.getByRole('button', { name: 'Camera' }).click();
  await page.getByRole('button', { name: 'Mute' }).click();
  await sees(ivy, 'Frank Moss');

  await page.getByRole('button', { name: 'Hang Up' }).click();
  await expect(page.getByRole('button', { name: 'Hang Up' })).toBeHidden();
  await expect(ivy.getByText('The call is over.')).toBeVisible();
  // It goes by itself; what stays is the note.
  await expect(ivy.getByText('The call is over.')).toBeHidden();
  for (const at of [page, ivy]) {
    await expect(
      at.getByRole('log').getByText(/^Call, \d+ sec$/)
    ).toBeVisible();
    await expect(
      at.getByRole('button', { name: 'Return to Call' })
    ).toBeHidden();
  }
});

test('goes through the server where there’s no way straight across', async ({
  page,
  browser,
  playwright,
}) => {
  const kim = await someoneNew({ browser, playwright }, page, 'Kim');
  // As iOS is in Lockdown Mode.
  await kim.addInitScript(() => {
    Object.assign(window, { RTCPeerConnection: undefined });
  });
  await ready(page, kim, 'Kim');
  await calls(page);
  await kim.getByRole('button', { name: 'Answer' }).click();
  await Promise.all([sees(page, 'Kim'), sees(kim, 'Frank Moss')]);
  await Promise.all([hears(page, 'Kim'), hears(kim, 'Frank Moss')]);
  await page.getByRole('button', { name: 'Hang Up' }).click();
});

test('goes on while the line to the server is down', async ({
  page,
  browser,
  playwright,
}) => {
  const lou = await someoneNew({ browser, playwright }, page, 'Lou');
  let up = true;
  let cut = async () => undefined as void;
  await page.routeWebSocket(/\/calls\//, (line) => {
    if (!up) return void line.close({ code: 1013 });
    line.connectToServer();
    cut = () => line.close({ code: 1013 });
  });
  await ready(page, lou, 'Lou');
  await calls(page);
  await lou.getByRole('button', { name: 'Answer' }).click();
  await sees(page, 'Lou');

  up = false;
  await cut();
  await expect(call(page, 'Lou').getByRole('status')).toHaveText(
    'Reconnecting…'
  );
  await Promise.all([sees(page, 'Lou'), sees(lou, 'Frank Moss')]);

  up = true;
  await expect(call(page, 'Lou').getByRole('status')).toBeEmpty();
  await sees(lou, 'Frank Moss');
  await page.getByRole('button', { name: 'Hang Up' }).click();
  await expect(lou.getByText('The call is over.')).toBeVisible();
});

test('finds the way straight across, though what was said of it at first was lost', async ({
  page,
  browser,
  playwright,
}) => {
  const uma = await someoneNew({ browser, playwright }, page, 'Uma');
  let first = true;
  let cut = async () => undefined as void;
  await page.routeWebSocket(/\/calls\//, (line) => {
    const [lossy, server] = [first, line.connectToServer()];
    first = false;
    cut = () => line.close({ code: 1013 });
    // At first nothing said of how to meet gets there; later, no packet does.
    const lost = (said: string | Buffer) =>
      lossy ? /^{"type":"(to|from)"/.test(String(said)) : Buffer.isBuffer(said);
    line.onMessage((said) => void (lost(said) || server.send(said)));
    server.onMessage((said) => void (lost(said) || line.send(said)));
  });
  await ready(page, uma, 'Uma');
  await calls(page);
  await uma.getByRole('button', { name: 'Answer' }).click();
  await Promise.all([sees(page, 'Uma'), sees(uma, 'Frank Moss')]);

  await cut();
  await expect(call(page, 'Uma').getByRole('status')).toHaveText(
    'Reconnecting…'
  );
  await expect(call(page, 'Uma').getByRole('status')).toBeEmpty();
  await Promise.all([hears(page, 'Uma'), hears(uma, 'Frank Moss')]);
  await Promise.all([sees(page, 'Uma'), sees(uma, 'Frank Moss')]);
  await page.getByRole('button', { name: 'Hang Up' }).click();
});

test('a call declined, and one given up on, are missed', async ({
  page,
  browser,
  playwright,
}) => {
  const max = await someoneNew({ browser, playwright }, page, 'Max');
  await ready(page, max, 'Max');
  await calls(page);
  await max.getByRole('button', { name: 'Decline' }).click();
  await expect(incoming(max)).toBeHidden();
  await expect(page.getByText('They can’t talk now.')).toBeVisible();
  await page.getByRole('button', { name: 'OK' }).click();
  // Its note is on the list, and no news to whoever turned it down.
  const row = chatsWindow(max).getByRole('link', { name: 'Frank Moss' });
  await expect(row).toContainText('Missed call');
  await expect(row).not.toContainText(/\d+ unread/);

  await calls(page);
  await expect(incoming(max)).toBeVisible();
  // Whoever is typing goes on typing: a call takes no key from them.
  await expect(incoming(max).locator(':focus')).toHaveCount(0);
  await page.getByRole('button', { name: 'Hang Up' }).click();
  await expect(incoming(max)).toBeHidden();
  await expect(row).toContainText(/(^|\D)1 unread/);
  await row.click();
  await expect(max.getByRole('log').getByText('Missed call')).toHaveCount(2);
});

test('hung up before it had gone through, and joined again, the call goes on', async ({
  page,
  browser,
  playwright,
}) => {
  const eve = await someoneNew({ browser, playwright }, page, 'Eve');
  // The first call reaches the server, but its answer is slower than
  // everything they do meanwhile, and so is the second's line.
  const [answer, line] = [held(), held()];
  await page.route('**/graphql', async (route) => {
    const body = route.request().postDataJSON() as {
      operationName?: string;
    } | null;
    if (body?.operationName !== 'StartCall') return route.fallback();
    const response = await route.fetch();
    await answer.wait;
    await route.fulfill({ response });
  });
  await page.routeWebSocket(/\/calls\//, async (socket) => {
    await line.wait;
    socket.connectToServer();
  });
  await ready(page, eve, 'Eve');
  await calls(page);
  await expect(incoming(eve)).toBeVisible();
  await page.getByRole('button', { name: 'Hang Up' }).click();
  await page.getByRole('button', { name: 'Join' }).click();
  await expect(call(page, 'Eve')).toBeVisible();

  const answered = page.waitForResponse(
    (response) =>
      response.request().postDataJSON()?.operationName === 'StartCall'
  );
  answer.letGo();
  await answered;
  // Time enough for the page to hang up the call it had left, if it would.
  await page.waitForTimeout(500);
  line.letGo();
  await eve.getByRole('button', { name: 'Answer' }).click();
  await Promise.all([sees(page, 'Eve'), sees(eve, 'Frank Moss')]);
  await page.getByRole('button', { name: 'Hang Up' }).click();
});

test('a channel’s call rings for nobody, and anyone in it joins', async ({
  page,
  browser,
  playwright,
}) => {
  const [pia, jo] = await Promise.all(
    ['Pia', 'Jo'].map((name) => someoneNew({ browser, playwright }, page, name))
  );
  const name = `calls-${Date.now().toString(36)}`;
  const id = await joinChannel(page, name);
  await joinChannel(pia, name);
  await joinChannel(jo, name);
  await Promise.all([page, pia, jo].map((at) => at.goto(`/${id}`)));

  await chooseMenu(page, 'File', 'Call…');
  await expect(page.getByText('It rings for nobody')).toBeVisible();
  await page.getByRole('button', { name: 'Call', exact: true }).click();
  const strip = pia.getByRole('group', { name: 'Call' });
  await expect(strip).toContainText('A call is on: 1 person.');
  await expect(incoming(pia)).toBeHidden();
  await strip.getByRole('button', { name: 'Join' }).click();
  await jo.getByRole('button', { name: 'Join' }).click();

  await Promise.all([
    sees(page, 'Pia'),
    sees(page, 'Jo'),
    sees(pia, 'Frank Moss'),
    sees(pia, 'Jo'),
    sees(jo, 'Pia'),
    hears(jo, 'Frank Moss'),
  ]);

  // Whoever started it may go: the others go on.
  await page.getByRole('button', { name: 'Hang Up' }).click();
  await expect(picture(pia, 'Frank Moss')).toBeHidden();
  await expect(page.getByRole('group', { name: 'Call' })).toContainText(
    'A call is on: 2 people.'
  );
  await sees(pia, 'Jo');
  await pia.close();
  await jo.getByRole('button', { name: 'Hang Up' }).click();
  await expect(page.getByRole('group', { name: 'Call' })).toBeHidden();
  await expect(
    page.getByRole('log').getByText(/^Call, \d+ sec$/)
  ).toBeVisible();
});

test('the call’s window is dragged, and made larger, and never lost', async ({
  page,
  browser,
  playwright,
}) => {
  const nia = await someoneNew({ browser, playwright }, page, 'Nia');
  await ready(page, nia, 'Nia');
  await calls(page);
  const bar = call(page, 'Nia').getByRole('heading', { name: 'Nia' });
  const before = await box(bar);
  const drag = async (x: number, y: number) => {
    await bar.hover();
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.up();
  };
  await drag(before.x - 200, before.y + 150);
  const after = await box(bar);
  expect(after.x).toBeLessThan(before.x - 150);
  expect(after.y).toBeGreaterThan(before.y + 100);
  // Thrown off the page, a piece of its title bar stays on it.
  await drag(640, 5000);
  const edge = await box(bar);
  expect(edge.y + edge.height).toBeLessThan(
    (await box(page.locator('html'))).height
  );

  const size = async () => (await box(call(page, 'Nia'))).width;
  const small = await size();
  await page.getByRole('button', { name: 'Larger' }).click();
  expect(await size()).toBeGreaterThan(small + 200);
  await page.getByRole('button', { name: 'Smaller' }).click();
  expect(await size()).toBe(small);
  await page.getByRole('button', { name: 'Close Call: Nia' }).click();
  await expect(call(page, 'Nia')).toBeHidden();
});

test('signing out hangs up', async ({ page, browser, playwright }) => {
  const ola = await someoneNew({ browser, playwright }, page, 'Ola');
  await ready(page, ola, 'Ola');
  await calls(page);
  await ola.getByRole('button', { name: 'Answer' }).click();
  await sees(page, 'Ola');
  await chooseMenu(ola, 'File', 'Log Out');
  await expect(page.getByText('The call is over.')).toBeVisible();
});
