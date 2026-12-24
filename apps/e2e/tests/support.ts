import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import { byteLength, encodeMovie, type Frames } from '@msgr/media';
import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type BrowserContextOptions,
  type Locator,
  type Page,
  type PlaywrightWorkerArgs,
} from '@playwright/test';

/** Every seeded account's password (apps/api/prisma/seed.ts). */
export const SEEDED_PASSWORD = 'password123';

export const menuBar = (page: Page) => page.getByRole('banner');
export const chatsWindow = (page: Page) =>
  page.getByRole('navigation', { name: 'Chats' });
/** A chat's window, found by its title: "Alice Johnson", "#general". */
export const chatWindow = (page: Page, title: string) =>
  page.getByRole('region', { name: title, exact: true });

/** Fills the login form and presses Return, as a person would. */
export async function signIn(
  page: Page,
  email: string,
  password = SEEDED_PASSWORD
) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByLabel('Password').press('Enter');
  await expect(chatsWindow(page)).toBeVisible();
}

/** Picks `item` from one of the menu bar's pull-down menus. */
export async function chooseMenu(page: Page, menu: string, item: string) {
  await menuBar(page).getByRole('button', { name: menu, exact: true }).click();
  await page.getByRole('menuitem', { name: item }).click();
}

/** Picks `item` from a chat's Attach menu: "Picture…", "Movie…", "Sound…" or "Draw…". */
export async function attach(chat: Locator, item: string) {
  await chat.getByRole('button', { name: 'Attach', exact: true }).click();
  await chat.page().getByRole('menuitem', { name: item }).click();
}

/** Someone else, in a browser of their own: no shared cookies. */
export async function anotherPerson(
  browser: Browser,
  options?: BrowserContextOptions
): Promise<Page> {
  const context = await browser.newContext(options);
  return context.newPage();
}

/** Joins the channel `name`, starting it if need be, as whoever `page` is: its chat's id. */
export async function joinChannel(page: Page, name: string): Promise<string> {
  const response = await page.request.post('/graphql', {
    data: {
      query: 'mutation ($name: String!) { joinChannel(name: $name) { id } }',
      variables: { name },
    },
  });
  const body = (await response.json()) as {
    data?: { joinChannel: { id: string } };
    errors?: unknown[];
  };
  if (!body.data) throw new Error(JSON.stringify(body.errors ?? body));
  return body.data.joinChannel.id;
}

/** Asks the API as whoever `request` is signed in as; its data, or it throws. */
export async function graphql<T>(
  request: APIRequestContext,
  query: string,
  variables = {}
): Promise<T> {
  const response = await request.post('/graphql', {
    data: { query, variables },
  });
  const body = (await response.json()) as { data?: T; errors?: unknown[] };
  if (!body.data) throw new Error(JSON.stringify(body.errors ?? body));
  return body.data;
}

/** Signs `request` in by the API: one login against the throttle, as any. */
export async function signInAs(request: APIRequestContext, email: string) {
  await graphql(
    request,
    'mutation ($email: String!, $password: String!) { login(email: $email, password: $password) { user { id } } }',
    { email, password: SEEDED_PASSWORD }
  );
}

/**
 * Someone new, signed up by the API with an invite from whoever `inviter`
 * is: another person for a spec that signing up spares the login throttle.
 */
export async function newcomer(
  playwright: PlaywrightWorkerArgs['playwright'],
  inviter: APIRequestContext,
  name: string
): Promise<APIRequestContext> {
  const { createInvite } = await graphql<{ createInvite: { code: string } }>(
    inviter,
    'mutation { createInvite { code } }'
  );
  const request = await playwright.request.newContext({
    baseURL: test.info().project.use.baseURL,
  });
  await graphql(
    request,
    'mutation ($input: SignUpInput!) { signUp(input: $input) { user { id } } }',
    {
      input: {
        inviteCode: createInvite.code,
        name,
        email: `${name.toLowerCase()}-${Date.now().toString(36)}@example.com`,
        password: SEEDED_PASSWORD,
      },
    }
  );
  return request;
}

/** Someone new whom `inviter` knows, signed in, in a browser of their own. */
export async function someoneNew(
  {
    browser,
    playwright,
  }: { browser: Browser; playwright: PlaywrightWorkerArgs['playwright'] },
  inviter: Page,
  name: string,
  options?: BrowserContextOptions
): Promise<Page> {
  const request = await newcomer(playwright, inviter.request, name);
  const page = await anotherPerson(browser, options);
  await page.context().addCookies((await request.storageState()).cookies);
  return page;
}

/** Where something is on the page, and how large. */
export async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (!found) throw new Error(`${locator} has no box`);
  return found;
}

/** Resolves once the page's feed has asked for messages, so none sent after are missed. */
export const feedListening = (page: Page) =>
  new Promise<void>((resolve) => {
    page.on('websocket', (socket) =>
      socket.on('framesent', ({ payload }) => {
        if (String(payload).includes('OnMessageReceivedForSidebar')) resolve();
      })
    );
  });

/** A page whose live connection (the socket) can be cut, and kept cut, at will. */
export async function liveConnection(page: Page) {
  const connection = { up: true, close: async () => undefined as void };
  await page.routeWebSocket(/\/graphql$/, (socket) => {
    if (!connection.up) return void socket.close({ code: 4000 });
    socket.connectToServer();
    connection.close = () => socket.close({ code: 4000 });
  });
  return {
    async cut() {
      connection.up = false;
      await connection.close();
    },
    restore() {
      connection.up = true;
    },
  };
}

/** A picture or movie as a browser puts it: its size, and its raw bytes. */
interface Put {
  readonly part: 'picture' | 'movie';
  readonly size: Readonly<Record<string, number>>;
  readonly bytes: Uint8Array;
}

/** 160×100, ink on its left half and paper on its right. */
export function halfInkPicture(): Put {
  const width = 160;
  const height = 100;
  const row = byteLength(width, 1);
  const bytes = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) bytes.fill(0xff, y * row, y * row + row / 2);
  return {
    part: 'picture',
    size: { width, height },
    bytes: deflateRawSync(bytes),
  };
}

/** A movie as a browser puts it. */
export const movieOf = (frames: Frames): Put => ({
  part: 'movie',
  size: { width: frames.width, height: frames.height, frames: frames.count },
  bytes: encodeMovie(frames),
});

/** Sends a picture or movie as the app does: its bytes put first, then the message naming them. */
export async function sendMedia(
  request: APIRequestContext,
  { part, size, bytes }: Put,
  message: { readonly chatId: string; readonly content?: string }
) {
  const id = randomUUID();
  const put = await request.put(`/media/${id}/${part}`, {
    params: size,
    headers: { 'content-type': 'application/octet-stream' },
    data: Buffer.from(bytes),
  });
  if (put.status() !== 204) throw new Error(await put.text());
  await graphql(
    request,
    'mutation ($input: SendMessageInput!) { sendMessage(input: $input) { id } }',
    { input: { id, ...message, uploaded: part.toUpperCase() } }
  );
}

const fixture = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url)));

/** One of GIPHY's files at the server's address for it, as the server gives them. */
const giphyAddress = (path: string) =>
  `/giphy/media?url=${encodeURIComponent(
    `https://media.giphy.com/media/${path}`
  )}`;

/** A GIF as the server finds it on GIPHY: its still is half ink, its movie a square sliding across. */
export const fakeGif = (id: string, title: string) => ({
  __typename: 'Gif',
  id,
  title,
  still: giphyAddress(`${id}/100_s.gif`),
  movie: giphyAddress(`${id}/200.mp4`),
});

export type GifSearch = { search?: string | null; after?: string | null };

/**
 * GIPHY, as the server would pass it on: the app's searches answered by
 * `answer` (data or errors, as GraphQL sends them), and each GIF's files
 * served, its still a GIF 200×100 with a black left half, its movie
 * `square.webm`, at once unless `hold` says to wait. The searches made are
 * returned, in order. The e2e never reaches GIPHY, whose key here is fake.
 */
export async function fakeGiphy(
  page: Page,
  answer: (search: GifSearch) => unknown | Promise<unknown>,
  { hold }: { hold?: Promise<unknown> } = {}
): Promise<GifSearch[]> {
  const searches: GifSearch[] = [];
  await page.route('**/graphql', async (route) => {
    const body = route.request().postDataJSON() as {
      operationName?: string;
      variables?: GifSearch;
    } | null;
    if (body?.operationName !== 'Gifs') return route.fallback();
    searches.push(body.variables ?? {});
    const json = await answer(body.variables ?? {});
    await route.fulfill({ json }).catch(() => undefined);
  });
  const still = fixture('half.gif');
  const movie = fixture('square.webm');
  await page.route(/\/giphy\/media\?url=/, async (route) => {
    const isMovie = decodeURIComponent(route.request().url()).includes('.mp4');
    if (isMovie) await hold;
    // One stopped while it was held is no longer asked for.
    await route
      .fulfill(
        isMovie
          ? { body: movie, contentType: 'video/webm' }
          : { body: still, contentType: 'image/gif' }
      )
      .catch(() => undefined);
  });
  return searches;
}
