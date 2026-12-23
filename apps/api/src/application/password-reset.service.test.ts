import { describe, expect, it, vi } from 'vitest';
import type { Email } from '../domain/user.js';
import {
  createTestApp,
  expectOk,
  fakeHash,
  fakePasswordHasher,
} from '../testing/harness.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Ada runs Msgr; Grace has forgotten her password. */
async function graceForgot(
  overrides: Parameters<typeof createTestApp>[0] = {}
) {
  const app = createTestApp({
    admins: ['ada@example.com' as Email],
    ...overrides,
  });
  const ada = await app.fixtures.user({ name: 'Ada' });
  const grace = await app.fixtures.user({
    name: 'Grace',
    passwordHash: fakeHash('forgotten'),
  });
  const admin = app.services().admin.admit(ada);
  if (!admin) throw new Error('Ada is an admin');
  const resets = () => app.services().passwordResets;
  return {
    app,
    ada,
    grace,
    resets,
    makeLink: async () => expectOk(await resets().create(admin, grace.id)),
    admin,
  };
}

const gone = {
  ok: false,
  error: { type: 'NotFound', entity: 'PasswordReset' },
};

describe('password resets', () => {
  it('let someone choose a new password and sign them in', async () => {
    const { app, grace, resets, makeLink } = await graceForgot();
    const { code } = await makeLink();

    expect(await resets().userOf(code)).toEqual(grace);
    const session = expectOk(
      await resets().redeem({ code, password: 'nanoseconds' })
    );

    expect(session.user).toEqual(grace);
    const { auth } = app.services();
    expect(await auth.authenticate(session.token)).toEqual(grace);
    const login = (password: string) =>
      auth.login({ email: grace.email, password });
    expect((await login('nanoseconds')).ok).toBe(true);
    expect((await login('forgotten')).ok).toBe(false);
  });

  it('sign them out everywhere else, live feeds included', async () => {
    const { app, ada, grace, resets, makeLink } = await graceForgot();
    const { auth } = app.services();
    const elsewhere = expectOk(
      await auth.login({ email: grace.email, password: 'forgotten' })
    );
    const [hers, adas] = [vi.fn(), vi.fn()];
    app.deps.liveSessions.hold(grace.id, hers);
    app.deps.liveSessions.hold(ada.id, adas);
    const { code } = await makeLink();

    expect(await auth.authenticate(elsewhere.token)).toEqual(grace);
    expect(hers).not.toHaveBeenCalled();
    const here = expectOk(
      await resets().redeem({ code, password: 'nanoseconds' })
    );

    expect(await auth.authenticate(elsewhere.token)).toBeNull();
    expect(await auth.authenticate(here.token)).toEqual(grace);
    expect(hers).toHaveBeenCalledTimes(1);
    expect(adas).not.toHaveBeenCalled();
    const next = expectOk(
      await auth.login({ email: grace.email, password: 'nanoseconds' })
    );
    expect(await auth.authenticate(next.token)).toEqual(grace);
  });

  it('work once', async () => {
    const { resets, makeLink } = await graceForgot();
    const { code } = await makeLink();
    expectOk(await resets().redeem({ code, password: 'nanoseconds' }));

    expect(await resets().redeem({ code, password: 'something-else' })).toEqual(
      gone
    );
    expect(await resets().userOf(code)).toBeNull();
  });

  it('expire after a day', async () => {
    let now = new Date('2030-01-01T00:00:00.000Z');
    const { resets, makeLink } = await graceForgot({ clock: () => now });
    const { code } = await makeLink();
    now = new Date(now.getTime() + DAY_MS);

    expect(await resets().userOf(code)).toBeNull();
    expect(await resets().redeem({ code, password: 'nanoseconds' })).toEqual(
      gone
    );
  });

  it('replace the one before, so only the newest link works', async () => {
    const { grace, resets, makeLink } = await graceForgot();
    const first = await makeLink();
    const second = await makeLink();

    expect(await resets().userOf(first.code)).toBeNull();
    expect(await resets().userOf(second.code)).toEqual(grace);
  });

  it('survive a password too short, to be tried again', async () => {
    const { resets, makeLink } = await graceForgot();
    const { code } = await makeLink();

    expect(await resets().redeem({ code, password: 'short' })).toMatchObject({
      ok: false,
      error: { type: 'InvalidInput', field: 'password' },
    });
    expectOk(await resets().redeem({ code, password: 'nanoseconds' }));
  });

  it('never pay for a hash on a made-up code', async () => {
    const hash = vi.fn(fakePasswordHasher.hash);
    const { resets } = await graceForgot({
      passwords: { ...fakePasswordHasher, hash },
    });

    for (const code of ['made-up', 'q7Hk2xZ0aB9cD4eF5gH6iJ']) {
      expect(await resets().redeem({ code, password: 'nanoseconds' })).toEqual(
        gone
      );
    }
    expect(hash).not.toHaveBeenCalled();
  });

  it('are for people who exist', async () => {
    const { resets, admin } = await graceForgot();

    expect(await resets().create(admin, 'nobody')).toEqual({
      ok: false,
      error: { type: 'NotFound', entity: 'User' },
    });
  });
});
