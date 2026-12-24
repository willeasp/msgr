import { describe, expect, it } from 'vitest';
import type { Chat } from '../domain/chat.js';
import { notFound } from '../domain/errors.js';
import { createTestApp, expectOk, nextEvent } from '../testing/harness.js';
import type { Line } from './switchboard.js';

const line: Line = {
  say: () => undefined,
  pass: () => undefined,
  close: () => undefined,
};

async function people() {
  const app = createTestApp();
  const [ada, bob, cyd] = await Promise.all(
    ['Ada', 'Bob', 'Cyd'].map((name) => app.fixtures.user({ name }))
  );
  if (!ada || !bob || !cyd) throw new Error('Nobody');
  const chat = expectOk(await app.services().chats.openDirect(ada, bob.id));
  /** The chat's call, seen as any request would. */
  const on = (of: Chat = chat) => app.services().calls.on(of);
  return { ...app, ada, bob, cyd, chat, on };
}

describe('calls', () => {
  it('are started in a chat the viewer is in, and told of to everyone there', async () => {
    const { ada, bob, cyd, chat, on, services, deps } = await people();
    const [his, others] = [bob, cyd].map((user) =>
      nextEvent(services().calls.changes(user))
    );

    expect(expectOk(await services().calls.start(ada, chat.id))).toEqual(chat);

    expect(on()).toMatchObject({ people: [ada.id], ringing: [bob.id] });
    expect(await his).toEqual(chat);
    expect(await others).toBe('nothing');
    deps.switchboard.stop();
  });

  it("answer someone who isn't in the chat as if there were none", async () => {
    const { ada, cyd, chat, on, services, deps } = await people();
    const { calls } = services();
    expect(await calls.start(cyd, chat.id)).toEqual({
      ok: false,
      error: notFound('Chat'),
    });
    await calls.start(ada, chat.id);
    const id = on()?.id ?? '';
    const missing = { ok: false, error: 'missing' };
    for (const call of [id, 'made-up']) {
      expect(await services().calls.join(cyd, call, null, line)).toEqual(
        missing
      );
    }
    calls.decline(cyd, id);
    expect(on()?.ringing).toHaveLength(1);
    deps.switchboard.stop();
  });

  it("can't be made with oneself", async () => {
    const { ada, services } = await people();
    const self = expectOk(await services().chats.openDirect(ada, ada.id));
    expect(await services().calls.start(ada, self.id)).toMatchObject({
      ok: false,
      error: { field: 'chatId' },
    });
  });

  it('are turned down by whoever they ring for', async () => {
    const { ada, bob, chat, on, services } = await people();
    await services().calls.start(ada, chat.id);
    services().calls.decline(bob, on()?.id ?? '');
    expect(on()).toBeNull();
  });
});
