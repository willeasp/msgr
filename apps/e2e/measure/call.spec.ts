import { expect, test, type Page } from '@playwright/test';
import { countRenders, rendersDuring } from '../tests/renders';
import {
  anotherPerson,
  chatsWindow,
  joinChannel,
  newcomer,
  signInAs,
} from '../tests/support';

/*
 * What a video call costs (ADR 0020), measured in the production build
 * between two browsers: what goes over the network, headers and all, as
 * WebRTC itself counts it, and what it takes of the main thread. Chromium's
 * pretend camera never holds still and its microphone beeps each second, so
 * a person at a desk costs less.
 */

const SECONDS = 10;
/** What IP and UDP put before each packet, which no browser counts. */
const HEADERS = 28;

/** Keeps every connection the page opens, to ask what it has sent. */
const keepConnections = (page: Page) =>
  page.addInitScript(() => {
    const kept: RTCPeerConnection[] = [];
    Object.assign(window, { kept });
    window.RTCPeerConnection = class extends RTCPeerConnection {
      constructor(...given: ConstructorParameters<typeof RTCPeerConnection>) {
        super(...given);
        kept.push(this);
      }
    };
  });

/** What the page has sent straight to others: bytes, and packets they went in. */
const sent = (page: Page) =>
  page.evaluate(async () => {
    const { kept } = window as unknown as { kept: RTCPeerConnection[] };
    let [bytes, packets] = [0, 0];
    for (const peer of kept) {
      (await peer.getStats()).forEach((report) => {
        if (report.type !== 'candidate-pair') return;
        bytes += report.bytesSent ?? 0;
        packets += report.packetsSent ?? 0;
      });
    }
    return { bytes, packets };
  });

test('what a call costs', async ({ page, browser, playwright }) => {
  test.setTimeout(60_000);
  await keepConnections(page);
  await signInAs(page.request, 'frank@example.com');
  const request = await newcomer(playwright, page.request, 'Rae');
  const rae = await anotherPerson(browser);
  await rae.context().addCookies((await request.storageState()).cookies);
  const chatId = await joinChannel(page, 'measured');
  await joinChannel(rae, 'measured');
  await countRenders(page);
  await Promise.all([page, rae].map((at) => at.goto(`/${chatId}`)));
  await expect(chatsWindow(page)).toBeVisible();

  await page.getByRole('button', { name: 'Call…' }).click();
  await page.getByRole('button', { name: 'Call', exact: true }).click();
  await rae.getByRole('button', { name: 'Join' }).click();
  await expect(
    page.getByRole('figure', { name: 'Rae' }).locator('canvas')
  ).toBeVisible();
  // Its first pictures are its largest, and the way across takes a moment.
  await page.waitForTimeout(4000);

  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const busy = async () => {
    const { metrics } = await cdp.send('Performance.getMetrics');
    return metrics.find(({ name }) => name === 'TaskDuration')?.value ?? 0;
  };
  const before = { ...(await sent(page)), busy: await busy() };
  const renders = await rendersDuring(page, 'body', () =>
    page.waitForTimeout(SECONDS * 1000)
  );
  const after = { ...(await sent(page)), busy: await busy() };

  const packets = after.packets - before.packets;
  const bytes = after.bytes - before.bytes + packets * HEADERS;
  console.log(
    JSON.stringify(
      {
        kilobitsEachWay: Math.round((bytes * 8) / SECONDS / 100) / 10,
        packetsPerSecond: packets / SECONDS,
        shownInTheWindow: await page.getByText(/KB\/s$/).textContent(),
        mainThread: `${(((after.busy - before.busy) / SECONDS) * 100).toFixed(
          1
        )}%`,
        renders: renders.total,
        rendered: renders.byLabel,
      },
      null,
      2
    )
  );
});
