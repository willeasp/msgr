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
import { MAIL_SERVER, type SentMail } from '../mail-server';
import { sessionFor } from '../session';

export const menuBar = (page: Page) => page.getByRole('banner');
export const chatsWindow = (page: Page) =>
  page.getByRole('navigation', { name: 'Chats' });
/** A chat's window, found by its title: "Alice Johnson", "#general". */
export const chatWindow = (page: Page, title: string) =>
  page.getByRole('region', { name: title, exact: true });

/** Signs `page` in as whoever has `email`, and shows their desktop. */
export async function signIn(page: Page, email: string) {
  await page.context().addCookies(await sessionCookies(email));
  await page.goto('/');
  await expect(chatsWindow(page)).toBeVisible();
}

/** What a browser holds once whoever has `email` is signed in there. */
export const sessionCookies = async (email: string) => [
  {
    name: 'token',
    value: await sessionFor(email),
    domain: 'localhost',
    path: '/',
    expires: -1,
    httpOnly: true,
    secure: false,
    sameSite: 'Lax' as const,
  },
];

/** Every mail to `address` so far, oldest first. */
export const mailTo = async (address: string) => {
  const response = await fetch(
    `${MAIL_SERVER}/emails/${encodeURIComponent(address)}`
  );
  return (await response.json()) as SentMail[];
};

/** The code in the email to `address` that `asking` has the server send. */
export async function emailedCode(
  address: string,
  asking: () => Promise<unknown>
): Promise<string> {
  const before = (await mailTo(address)).length;
  await asking();
  let mail: SentMail | undefined;
  await expect
    .poll(async () => (mail = (await mailTo(address))[before]), {
      intervals: [20],
    })
    .toBeDefined();
  return /^\d{8}$/m.exec(mail?.text ?? '')?.[0] ?? '';
}

/** Asks for a code on the login page; the one emailed. */
export const askForCode = (page: Page, email: string) =>
  emailedCode(email, async () => {
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Email').press('Enter');
  });

/** Signs in as a person does, on the login page: their email, then the code sent there. */
export async function signInByEmail(page: Page, email: string) {
  await page.getByLabel('Code').fill(await askForCode(page, email));
  await expect(chatsWindow(page)).toBeVisible();
}

/** Joins as a person does, on an invite's page: a name, an email, then the code sent there. */
export async function joinByEmail(page: Page, name: string, email: string) {
  const code = await emailedCode(email, async () => {
    await page.getByLabel('Name').fill(name);
    await page.getByLabel('Email').fill(email);
    await page.getByRole('button', { name: 'Email Me a Code' }).click();
  });
  await page.getByLabel('Code').fill(code);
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

/** Asks the API as whoever has `email`, apart from any page. */
export const requestAs = async (
  playwright: PlaywrightWorkerArgs['playwright'],
  email: string
): Promise<APIRequestContext> =>
  playwright.request.newContext({
    baseURL: test.info().project.use.baseURL,
    storageState: { cookies: await sessionCookies(email), origins: [] },
  });

/** Someone new, who joined by the API with an invite from whoever `inviter` is. */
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
  const joining = { inviteCode: createInvite.code, name };
  const email = `${name.toLowerCase()}-${Date.now().toString(36)}@example.com`;
  let requestId = '';
  const code = await emailedCode(email, async () => {
    const { sendCode } = await graphql<{ sendCode: string }>(
      request,
      'mutation ($input: SendCodeInput!) { sendCode(input: $input) }',
      { input: { email, joining } }
    );
    requestId = sendCode;
  });
  await graphql(
    request,
    'mutation ($input: JoinInput!) { join(input: $input) { user { id } } }',
    { input: { ...joining, requestId, code } }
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
