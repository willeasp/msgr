import {
  BEAT_MS,
  LINE_LOST_MS,
  RING_MS,
  type CallEnd,
  type CallSignal,
} from '@msgr/media';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_CALL_PEOPLE, type Call, type Seat } from '../domain/call.js';
import type { Chat } from '../domain/chat.js';
import type { User } from '../domain/user.js';
import {
  createTestApp,
  expectOk,
  fakeBrowser,
  recordingPushSender,
} from '../testing/harness.js';
import type { CountCall } from './ports.js';
import type { Line } from './switchboard.js';

/** A line that remembers all it was told. */
function recordingLine() {
  const said: CallSignal[] = [];
  const passed: number[][] = [];
  const closed: (CallEnd | null)[] = [];
  const line: Line = {
    say: (signal) => said.push(signal),
    pass: (seat, packet) => passed.push([seat, ...packet]),
    close: (why) => closed.push(why),
  };
  const last = <T extends CallSignal['type']>(type: T) =>
    said.filter(
      (signal): signal is Extract<CallSignal, { type: T }> =>
        signal.type === type
    )[said.filter((signal) => signal.type === type).length - 1];
  return { line, said, passed, closed, last };
}

/** Lets what the switchboard started, and doesn't wait for, be done. */
const settled = () => vi.advanceTimersByTimeAsync(0);

async function exchange() {
  const push = recordingPushSender();
  const counted: Parameters<CountCall>[] = [];
  const app = createTestApp({
    clock: () => new Date(),
    countCall: (...call) => void counted.push(call),
    pushSender: push.sender,
    stunUrl: 'stun:stun.example.com',
  });
  const { switchboard, repositories } = app.deps;
  const [ada, bob, cyd] = (await Promise.all(
    ['Ada', 'Bob', 'Cyd'].map(async (name) => {
      const user = await app.fixtures.user({ name });
      await repositories.pushSubscriptions.save(user.id, fakeBrowser(name));
      return user;
    })
  )) as [User, User, User];
  const direct = expectOk(await app.services().chats.openDirect(ada, bob.id));
  const group = await app.fixtures.groupChat('Weekend', [ada, bob, cyd]);

  const start = async (chat: Chat, by: User): Promise<Call> => {
    const call = expectOk(switchboard.start(chat, by));
    await settled();
    return call;
  };
  /** Someone's page joins, with a line that records. */
  const join = (chat: Chat, user: User, seat: Seat | null = null) => {
    const line = recordingLine();
    const call = switchboard.on(chat.id);
    if (!call) throw new Error('No call');
    const place = expectOk(
      switchboard.join(call.id, chat, user.id, seat, line.line)
    );
    return { ...line, place, seat: line.last('welcome').seat as Seat };
  };
  const notes = async (chat: Chat) =>
    (
      await repositories.messages.findPages([chat.id], {
        kind: 'newest',
        limit: 9,
      })
    ).map(({ senderId, call }) => ({ by: senderId, call }));
  const pushed = () =>
    push.sent.map(({ endpoint, notification }) => [
      endpoint.split('/').pop(),
      notification.title,
      notification.body,
    ]);
  const unread = (user: User, chat: Chat) =>
    repositories.reads
      .countUnread(user.id, [chat.id])
      .then(([total]) => total?.count ?? 0);
  return {
    ...app,
    counted,
    switchboard,
    ada,
    bob,
    cyd,
    direct,
    group,
    start,
    join,
    notes,
    pushed,
    unread,
  };
}

describe('the switchboard', () => {
  beforeEach(() => void vi.useFakeTimers({ now: new Date('2030-01-01') }));
  afterEach(() => void vi.useRealTimers());

  it('rings, connects two, and notes how long they talked', async () => {
    const { ada, bob, direct, start, join, ...app } = await exchange();

    const call = await start(direct, ada);
    expect(call).toMatchObject({ people: [ada.id], ringing: [bob.id] });
    expect(app.pushed()).toEqual([
      ['Bob', 'Ada is calling', 'Open Msgr to answer.'],
    ]);

    const hers = join(direct, ada);
    expect(hers.said).toEqual([
      { type: 'welcome', seat: 0, stun: 'stun:stun.example.com' },
      {
        type: 'people',
        people: [{ seat: 0, userId: ada.id, muted: true, camera: false }],
        ringing: [bob.id],
        seconds: null,
      },
    ]);

    await vi.advanceTimersByTimeAsync(8_000);
    hers.place.beat();
    const his = join(direct, bob);
    for (const { last } of [hers, his]) {
      expect(last('people')).toMatchObject({
        people: [{ userId: ada.id }, { userId: bob.id }],
        ringing: [],
        seconds: 0,
      });
    }

    await vi.advanceTimersByTimeAsync(4_000);
    his.place.hangUp();
    await settled();
    expect([hers.closed, his.closed]).toEqual([['ended'], ['ended']]);
    expect(app.switchboard.on(direct.id)).toBeNull();
    expect(await app.notes(direct)).toEqual([
      { by: ada.id, call: { seconds: 4, missedBy: [] } },
    ]);
    expect(app.counted).toEqual([['answered', 4]]);
    // They were in it: there's nothing to tell them, or for them to read.
    expect(app.pushed()).toHaveLength(1);
    expect(await app.unread(bob, direct)).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives up on nobody answering, and tells them what they missed', async () => {
    const { ada, bob, direct, start, join, ...app } = await exchange();
    await start(direct, ada);
    const hers = join(direct, ada);

    for (let waited = 0; waited < RING_MS; waited += BEAT_MS) {
      hers.place.beat();
      await vi.advanceTimersByTimeAsync(BEAT_MS);
    }

    expect(hers.closed).toEqual(['unanswered']);
    expect(await app.notes(direct)).toEqual([
      { by: ada.id, call: { seconds: null, missedBy: [bob.id] } },
    ]);
    expect(app.counted).toEqual([['missed', 0]]);
    expect(app.pushed()[1]).toEqual(['Bob', 'Ada', 'Missed call.']);
    expect(await app.unread(bob, direct)).toBe(1);
  });

  it('ends a call between two when it is turned down, without saying it was missed', async () => {
    const { ada, bob, direct, start, join, ...app } = await exchange();
    await start(direct, ada);
    const hers = join(direct, ada);

    app.switchboard.decline(direct.id, bob.id);
    await settled();

    expect(hers.closed).toEqual(['declined']);
    expect(await app.notes(direct)).toEqual([
      { by: ada.id, call: { seconds: null, missedBy: [] } },
    ]);
    expect(app.pushed()).toHaveLength(1);
    expect(await app.unread(bob, direct)).toBe(0);
  });

  it('reads nothing for whoever knew of the call: what they hadn’t read, they still haven’t', async () => {
    const { ada, bob, direct, start, join, ...app } = await exchange();
    expectOk(
      await app
        .services()
        .messages.send(ada, { chatId: direct.id, content: 'Call me?' })
    );
    await start(direct, ada);
    join(direct, ada);
    app.switchboard.decline(direct.id, bob.id);
    await settled();

    expect((await app.notes(direct)).at(-1)?.call?.missedBy).toEqual([]);
    expect(await app.unread(bob, direct)).toBe(1);
  });

  it('is over at once when its caller hangs up before their line opened, or after losing it', async () => {
    const { ada, bob, direct, start, join, ...app } = await exchange();
    await start(direct, ada);
    app.switchboard.decline(direct.id, ada.id);
    expect(app.switchboard.on(direct.id)).toBeNull();

    await start(direct, ada);
    const [hers, his] = [join(direct, ada), join(direct, bob)];
    // With a line open, that's how they'd say so.
    app.switchboard.decline(direct.id, ada.id);
    expect(his.closed).toEqual([]);
    hers.place.lost();
    app.switchboard.decline(direct.id, ada.id);
    expect(his.closed).toEqual(['ended']);
  });

  it('keeps a group together until the last has gone', async () => {
    const { ada, bob, cyd, group, start, join, ...app } = await exchange();
    await start(group, ada);
    const hers = join(group, ada);
    const his = join(group, bob);
    app.switchboard.decline(group.id, cyd.id);
    expect(hers.last('people').ringing).toEqual([]);

    hers.place.hangUp();
    expect(hers.closed).toEqual(['ended']);
    expect(his.last('people').people.map(({ userId }) => userId)).toEqual([
      bob.id,
    ]);

    // Turned down isn't shut out.
    const theirs = join(group, cyd);
    his.place.hangUp();
    expect(theirs.closed).toEqual([]);
    theirs.place.hangUp();
    await settled();
    expect(await app.notes(group)).toHaveLength(1);
    expect(app.pushed()).toHaveLength(2);
  });

  it('tells whoever missed a call that others answered, and only them', async () => {
    const { ada, bob, cyd, group, start, join, ...app } = await exchange();
    await start(group, ada);
    const [hers, his] = [join(group, ada), join(group, bob)];
    await vi.advanceTimersByTimeAsync(1000);
    hers.place.hangUp();
    his.place.hangUp();
    await settled();

    expect(app.pushed().slice(2)).toEqual([
      ['Cyd', expect.stringMatching(/^Ada/), 'Call, 1 sec.'],
    ]);
    expect(await app.unread(cyd, group)).toBe(1);
    expect(await app.unread(bob, group)).toBe(0);
  });

  it('has one call per chat: starting another joins it', async () => {
    const { ada, bob, direct, start } = await exchange();
    const call = await start(direct, ada);
    expect(await start(direct, bob)).toBe(call);
  });

  it('passes packets from page to page, saying whose they are', async () => {
    const { ada, bob, cyd, group, start, join } = await exchange();
    await start(group, ada);
    const [hers, his, theirs] = [ada, bob, cyd].map((user) =>
      join(group, user)
    ) as [
      ReturnType<typeof join>,
      ReturnType<typeof join>,
      ReturnType<typeof join>
    ];

    hers.place.pass(theirs.seat, Uint8Array.of(9, 8, 7));
    theirs.place.pass(his.seat, Uint8Array.of(6));
    his.place.pass(77 as Seat, Uint8Array.of(5)); // nobody's

    expect(theirs.passed).toEqual([[hers.seat, 9, 8, 7]]);
    expect(his.passed).toEqual([[theirs.seat, 6]]);
    expect(hers.passed).toEqual([]);
  });

  it('passes on what two pages say about the way between them, and how they show themselves', async () => {
    const { ada, bob, direct, start, join } = await exchange();
    await start(direct, ada);
    const [hers, his] = [join(direct, ada), join(direct, bob)];

    hers.place.tell(his.seat, 'an offer');
    expect(his.last('from')).toEqual({
      type: 'from',
      seat: hers.seat,
      said: 'an offer',
    });
    expect(hers.last('from')).toBeUndefined();

    his.place.show({ muted: false, camera: true });
    expect(hers.last('people').people[1]).toMatchObject({
      muted: false,
      camera: true,
    });
  });

  it('keeps the place of a page that lost its line, and its seat when it is back', async () => {
    const { ada, bob, direct, start, join, ...app } = await exchange();
    await start(direct, ada);
    const [hers, his] = [join(direct, ada), join(direct, bob)];

    his.place.lost();
    await vi.advanceTimersByTimeAsync(BEAT_MS - 1);
    expect(app.switchboard.on(direct.id)?.people).toHaveLength(2);
    const back = join(direct, bob, his.seat);
    expect(back.seat).toBe(his.seat);
    // The line it had says nothing more for it.
    his.place.hangUp();
    his.place.tell(hers.seat, 'old');
    expect(hers.last('from')).toBeUndefined();

    back.place.lost();
    for (let waited = 0; waited < LINE_LOST_MS; waited += BEAT_MS) {
      hers.place.beat();
      await vi.advanceTimersByTimeAsync(BEAT_MS);
    }
    expect(hers.closed).toEqual(['ended']);
  });

  it("gives someone's place to their newest page, on a seat of its own", async () => {
    const { ada, bob, direct, start, join } = await exchange();
    await start(direct, ada);
    const [hers, laptop] = [join(direct, ada), join(direct, bob)];
    const phone = join(direct, bob);

    expect(laptop.closed).toEqual(['elsewhere']);
    expect(phone.seat).not.toBe(laptop.seat);
    expect(hers.last('people').people.map(({ seat }) => seat)).toEqual([
      hers.seat,
      phone.seat,
    ]);
    laptop.place.lost();
    await vi.advanceTimersByTimeAsync(BEAT_MS);
    expect(hers.closed).toEqual([]);
  });

  it('loses a line that answers no beats', async () => {
    const { ada, direct, start, join, ...app } = await exchange();
    await start(direct, ada);
    const hers = join(direct, ada);

    await vi.advanceTimersByTimeAsync(2 * BEAT_MS);
    expect(hers.said.filter(({ type }) => type === 'beat')).toHaveLength(2);
    expect(hers.closed).toEqual([]);
    await vi.advanceTimersByTimeAsync(BEAT_MS);
    expect(hers.closed).toEqual([null]);
    await vi.advanceTimersByTimeAsync(LINE_LOST_MS);
    expect(app.switchboard.on(direct.id)).toBeNull();
  });

  it('ends a call whose caller never came to it', async () => {
    const { ada, direct, start, ...app } = await exchange();
    await start(direct, ada);
    await vi.advanceTimersByTimeAsync(LINE_LOST_MS);
    expect(app.switchboard.on(direct.id)).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('takes no more people than fit, nor anyone to a call that is over', async () => {
    const { ada, group, start, join, ...app } = await exchange();
    const call = await start(group, ada);
    for (let i = 1; i < MAX_CALL_PEOPLE; i++) {
      join(group, await app.fixtures.user({ name: `Person ${i}` }));
    }
    const { line } = recordingLine();
    const enter = (user: User) =>
      app.switchboard.join(call.id, group, user.id, null, line);
    expect(enter(app.cyd)).toEqual({ ok: false, error: 'full' });
    app.switchboard.stop();
    expect(enter(app.cyd)).toEqual({ ok: false, error: 'missing' });
  });

  it('takes whoever leaves a channel out of its call, and rings for nobody there', async () => {
    const { ada, bob, start, join, ...app } = await exchange();
    const { chats } = app.services();
    expectOk(await chats.joinChannel(ada, 'general'));
    const channel = expectOk(await chats.joinChannel(bob, 'general'));
    expect((await start(channel, ada)).ringing).toEqual([]);
    expect(app.pushed()).toEqual([]);
    const [hers, his] = [join(channel, ada), join(channel, bob)];

    expectOk(await app.services().chats.leaveChannel(bob, channel.id));
    expect(his.closed).toEqual(['ended']);
    expect(hers.last('people').people).toHaveLength(1);

    // Alone in a channel, with nobody ever there, leaves nothing to say.
    hers.place.hangUp();
    await settled();
    expect(await app.notes(channel)).toHaveLength(1);
    await start(channel, ada);
    join(channel, ada).place.hangUp();
    await settled();
    expect(await app.notes(channel)).toHaveLength(1);
    expect(app.counted[1]).toEqual(['alone', 0]);
  });

  it('lets go of everything when the server stops', async () => {
    const { ada, bob, direct, start, join, ...app } = await exchange();
    await start(direct, ada);
    const [hers, his] = [join(direct, ada), join(direct, bob)];
    await vi.advanceTimersByTimeAsync(3_000);
    app.switchboard.stop();
    expect([hers.closed, his.closed]).toEqual([[null], [null]]);
    expect(app.counted).toEqual([['interrupted', 3]]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
