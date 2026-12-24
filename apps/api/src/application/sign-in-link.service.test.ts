import { describe, expect, it, vi } from 'vitest';
import type { Email } from '../domain/user.js';
import { createTestApp, expectOk } from '../testing/harness.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Ada runs Msgr; Grace can't get at her email. */
async function graceIsOut(overrides: Parameters<typeof createTestApp>[0] = {}) {
  const app = createTestApp({
    admins: ['ada@example.com' as Email],
    ...overrides,
  });
  const ada = await app.fixtures.user({ name: 'Ada' });
  const grace = await app.fixtures.user({ name: 'Grace' });
  const admin = app.services().admin.admit(ada);
  if (!admin) throw new Error('Ada is an admin');
  const links = () => app.services().signInLinks;
  return {
    app,
    ada,
    grace,
    links,
    makeLink: async () => expectOk(await links().create(admin, grace.id)),
    admin,
  };
}

const gone = {
  ok: false,
  error: { type: 'NotFound', entity: 'SignInLink' },
};

describe('sign-in links', () => {
  it('sign their person in, and out everywhere else, live feeds included', async () => {
    const { app, ada, grace, links, makeLink } = await graceIsOut();
    const { auth } = app.services();
    const elsewhere = await app.tokenFor(grace);
    const [hers, adas] = [vi.fn(), vi.fn()];
    app.deps.liveSessions.hold(grace.id, hers);
    app.deps.liveSessions.hold(ada.id, adas);
    const { code } = await makeLink();

    expect(await links().userOf(code)).toEqual(grace);
    expect(await auth.authenticate(elsewhere)).toEqual(grace);
    expect(hers).not.toHaveBeenCalled();
    const here = expectOk(await links().redeem(code));

    expect(here.user).toEqual(grace);
    expect(await auth.authenticate(here.token)).toEqual(grace);
    expect(await auth.authenticate(elsewhere)).toBeNull();
    expect(hers).toHaveBeenCalledTimes(1);
    expect(adas).not.toHaveBeenCalled();
  });

  it('are gone alike once used, replaced or a day old, or if made up', async () => {
    let now = new Date('2030-01-01T00:00:00.000Z');
    const { grace, links, makeLink } = await graceIsOut({ clock: () => now });
    const used = await makeLink();
    expectOk(await links().redeem(used.code));
    const replaced = await makeLink();
    const newest = await makeLink();
    expect(await links().userOf(replaced.code)).toBeNull();
    expect(await links().userOf(newest.code)).toEqual(grace);
    now = new Date(now.getTime() + DAY_MS);

    for (const code of [used.code, replaced.code, newest.code, 'made-up']) {
      expect(await links().userOf(code)).toBeNull();
      expect(await links().redeem(code)).toEqual(gone);
    }
  });

  it('are for people who exist', async () => {
    const { links, admin } = await graceIsOut();

    expect(await links().create(admin, 'nobody')).toEqual({
      ok: false,
      error: { type: 'NotFound', entity: 'User' },
    });
  });
});
