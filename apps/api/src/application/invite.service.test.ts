import { describe, expect, it, vi } from 'vitest';
import { newInvite, type InviteCode } from '../domain/invite.js';
import type { DisplayName, Email } from '../domain/user.js';
import {
  createTestApp,
  expectOk,
  recordingMailer,
} from '../testing/harness.js';

describe('invites', () => {
  it('makes a single-use invite that lasts a week', async () => {
    const app = createTestApp();
    const ada = await app.fixtures.user({ name: 'Ada' });

    const invite = await app.services().invites.create(ada);

    expect(invite).toEqual({
      code: 'invite0000000000000001',
      invitedBy: ada.id,
      expiresAt: new Date('2030-01-08T00:00:00.000Z'),
    });
    expect(
      await app.deps.repositories.invites.isRedeemable(
        invite.code,
        new Date('2030-01-07T23:59:59.000Z')
      )
    ).toBe(true);
  });

  it('says whether an invite can still let someone join, the same for used, expired and made-up ones', async () => {
    const app = createTestApp();
    const ada = await app.fixtures.user({ name: 'Ada' });
    const invites = app.services().invites;
    const used = await invites.create(ada);
    await app.deps.repositories.invites.redeem(
      used.code,
      { email: 'grace@example.com' as Email, name: 'Grace' as DisplayName },
      app.deps.clock()
    );
    const expired = 'expired000000000000000' as InviteCode;
    await app.deps.repositories.invites.create(
      newInvite(expired, ada.id, new Date('2020-01-01T00:00:00.000Z'))
    );
    const fresh = await invites.create(ada);

    expect(await invites.isRedeemable(fresh.code)).toBe(true);
    for (const code of [
      used.code,
      expired,
      'made-up',
      'invite9999999999999999',
    ]) {
      expect(await invites.isRedeemable(code)).toBe(false);
    }
  });
});

describe('emailing an invite', () => {
  async function adaInvites(
    overrides: Parameters<typeof createTestApp>[0] = {}
  ) {
    const mail = recordingMailer();
    const app = createTestApp({ mailer: mail.mailer, ...overrides });
    const ada = await app.fixtures.user({ name: 'Ada' });
    const { code } = await app.services().invites.create(ada);
    const send = (email: string, input = {}) =>
      app.services().invites.email(ada, { code, email, ...input });
    return { ...app, sent: mail.sent, ada, code, send };
  }

  it("sends its link, in the inviter's name", async () => {
    const { sent, code, send } = await adaInvites();

    expectOk(await send(' Grace@Example.com '));

    expect(sent).toEqual([
      {
        to: 'grace@example.com',
        subject: 'Ada invited you to Msgr',
        text: expect.stringContaining(
          `\nhttps://msgr.example/invite/${code}\n`
        ),
      },
    ]);
  });

  it('sends nothing to no email, to someone here already, or for an invite that is gone', async () => {
    const { fixtures, sent, send } = await adaInvites();
    await fixtures.user({ name: 'Grace' });

    for (const email of ['grace', 'grace@example.com']) {
      expect(await send(email)).toMatchObject({
        ok: false,
        error: { type: 'InvalidInput', field: 'email' },
      });
    }
    for (const code of ['made-up', 'invite9999999999999999']) {
      expect(await send('linus@example.com', { code })).toEqual({
        ok: false,
        error: { type: 'NotFound', entity: 'Invite' },
      });
    }
    expect(sent).toEqual([]);
  });

  it('lets nobody send many, and nobody be sent many', async () => {
    const tooMany = { ok: false, error: { type: 'TooManyAttempts' } };
    const { fixtures, services, code, send } = await adaInvites();
    for (let n = 0; n < 6; n++) expectOk(await send(`friend-${n}@example.com`));
    expect(await send('linus@example.com')).toEqual(tooMany);

    for (let n = 0; n <= 6; n++) {
      const someone = await fixtures.user({ name: `Member ${n}` });
      const sent = await services().invites.email(someone, {
        code,
        email: 'linus@example.com',
      });
      if (n < 6) expectOk(sent);
      else expect(sent).toEqual(tooMany);
    }
  });

  it('says so when it could not be sent', async () => {
    const log = vi.spyOn(console, 'error').mockReturnValue(undefined);
    const down = new Error('Resend is down');
    const { send } = await adaInvites({
      mailer: { send: () => Promise.reject(down) },
    });

    expect(await send('grace@example.com')).toMatchObject({
      ok: false,
      error: { type: 'Unavailable', service: 'The mail service' },
    });
    expect(log).toHaveBeenCalledWith(expect.any(String), down);
    log.mockRestore();
  });
});
