import { describe, expect, it, vi } from 'vitest';
import { newInvite, type InviteCode } from '../domain/invite.js';
import { mailRefused } from '../domain/mail.js';
import { err } from '../domain/result.js';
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
      email: null,
      expiresAt: new Date('2030-01-08T00:00:00.000Z'),
    });
    expect(
      await app.deps.repositories.invites.findRedeemable(
        invite.code,
        new Date('2030-01-07T23:59:59.000Z')
      )
    ).toMatchObject({ email: null });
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

    expect(await invites.findRedeemable(fresh.code)).toMatchObject({
      email: null,
    });
    for (const code of [
      used.code,
      expired,
      'made-up',
      'invite9999999999999999',
    ]) {
      expect(await invites.findRedeemable(code)).toBeNull();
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
    const send = (email: string, from = ada) =>
      app.services().invites.email(from, email);
    return { ...app, sent: mail.sent, send };
  }

  it("sends one of its own, in the inviter's name, that lets in that email alone", async () => {
    const { services, sent, send } = await adaInvites();

    expect(expectOk(await send(' Grace@Example.com '))).toBe(
      'grace@example.com'
    );

    expect(sent).toMatchObject([
      { to: 'grace@example.com', subject: 'Ada invited you to Msgr' },
    ]);
    const code = /^https:\/\/msgr\.example\/invite\/(\S+)$/m.exec(
      sent[0]?.text ?? ''
    )?.[1];
    expect(await services().invites.findRedeemable(code ?? '')).toMatchObject({
      email: 'grace@example.com',
    });
  });

  it('sends nothing to no email, nor to someone here already', async () => {
    const { fixtures, sent, send } = await adaInvites();
    await fixtures.user({ name: 'Grace' });

    for (const email of ['grace', 'grace@example.com']) {
      expect(await send(email)).toMatchObject({
        ok: false,
        error: { type: 'InvalidInput', field: 'email' },
      });
    }
    expect(sent).toEqual([]);
  });

  it('lets nobody send many, and nobody be sent many', async () => {
    const tooMany = { ok: false, error: { type: 'TooManyAttempts' } };
    const { fixtures, send } = await adaInvites();
    for (let n = 0; n < 6; n++) expectOk(await send(`friend-${n}@example.com`));
    expect(await send('linus@example.com')).toEqual(tooMany);

    for (let n = 0; n <= 6; n++) {
      const sent = await send(
        'linus@example.com',
        await fixtures.user({ name: `Member ${n}` })
      );
      if (n < 6) expectOk(sent);
      else expect(sent).toEqual(tooMany);
    }
  });

  it('leaves the rest of the day’s mail to codes', async () => {
    const { sent, send } = await adaInvites({
      inviteMailThrottle: { attempt: () => false },
    });

    expect(await send('grace@example.com')).toEqual({
      ok: false,
      error: { type: 'TooManyAttempts' },
    });
    expect(sent).toEqual([]);
  });

  it('says so when it could not be sent', async () => {
    const log = vi.spyOn(console, 'error').mockReturnValue(undefined);
    const down = new Error('Resend is down');
    const { send } = await adaInvites({
      mailer: { send: () => Promise.reject(down) },
    });

    expect(await send('grace@example.com')).toMatchObject({
      ok: false,
      error: { type: 'InvalidInput', field: 'email' },
    });
    expect(log).toHaveBeenCalledWith(expect.any(String), down);
    log.mockRestore();
  });

  it('says so when no mail can go to the address, and logs nothing: it’s their mistake', async () => {
    const log = vi.spyOn(console, 'error').mockReturnValue(undefined);
    const { send } = await adaInvites({
      mailer: { send: async () => err(mailRefused()) },
    });

    expect(await send('grace@example')).toMatchObject({
      ok: false,
      error: { type: 'InvalidInput', field: 'email' },
    });
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });
});
