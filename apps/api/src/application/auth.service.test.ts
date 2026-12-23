import { describe, expect, it, vi } from 'vitest';
import type { Clock } from './ports.js';
import { UserId, type Email } from '../domain/user.js';
import { createMemoryThrottle } from '../infrastructure/throttle.js';
import { createJwtTokenService } from '../infrastructure/token-service.js';
import { newInvite, type InviteCode } from '../domain/invite.js';
import {
  createTestApp,
  expectOk,
  fakeBrowser,
  fakeHash,
  fakePasswordHasher,
  nextEvent,
  recordingMailer,
  recordingPushSender,
} from '../testing/harness.js';

async function appWithAda() {
  const app = createTestApp();
  const ada = await app.fixtures.user({
    name: 'Ada',
    email: 'ada@example.com',
    passwordHash: fakeHash('correct horse'),
  });
  return { ...app, ada };
}

/** An app whose emails can be read. */
function mailedApp(overrides: Parameters<typeof createTestApp>[0] = {}) {
  const mail = recordingMailer();
  const app = createTestApp({ mailer: mail.mailer, ...overrides });
  const auth = () => app.services().auth;
  return {
    ...app,
    sent: mail.sent,
    auth,
    /** Asks for a code, waits for its email and reads it. */
    codeFor: async (email: string, inviteCode?: string) => {
      const before = mail.sent.length;
      const requestId = expectOk(await auth().sendCode({ email, inviteCode }));
      await vi.waitFor(() => expect(mail.sent.length).toBe(before + 1));
      const code = /^\d{8}$/m.exec(mail.sent.at(-1)?.text ?? '')?.[0] ?? '';
      return { requestId, code };
    },
  };
}

const WRONG = {
  ok: false,
  error: { type: 'InvalidInput', field: 'code' },
};

describe('signing in with a code', () => {
  it('signs in whoever reads the email', async () => {
    const { fixtures, auth, codeFor, sent } = mailedApp();
    const ada = await fixtures.user({ name: 'Ada' });

    const answer = await codeFor(' ADA@example.com ');
    const session = expectOk(await auth().signIn(answer));

    expect(sent).toMatchObject([{ to: 'ada@example.com' }]);
    expect(session.user).toEqual(ada);
    expect(await auth().authenticate(session.token)).toEqual(ada);
  });

  it('works once', async () => {
    const { fixtures, auth, codeFor } = mailedApp();
    await fixtures.user({ name: 'Ada' });
    const answer = await codeFor('ada@example.com');
    expectOk(await auth().signIn(answer));

    expect(await auth().signIn(answer)).toMatchObject(WRONG);
  });

  it('answers the same for an email nobody has, and writes to nobody', async () => {
    const { fixtures, auth, codeFor, sent } = mailedApp();
    await fixtures.user({ name: 'Ada' });
    const known = await codeFor('ada@example.com');
    const unknown = expectOk(
      await auth().sendCode({ email: 'nobody@example.com' })
    );

    expect(unknown).toHaveLength(known.requestId.length);
    expect(
      await auth().signIn({ requestId: unknown, code: '99999999' })
    ).toEqual(
      await auth().signIn({ requestId: known.requestId, code: '99999999' })
    );
    expect(sent).toHaveLength(1);
  });

  it('takes no longer when there is someone to write to', async () => {
    const never = new Promise<void>(() => undefined);
    const { fixtures, auth } = mailedApp({ mailer: { send: () => never } });
    await fixtures.user({ name: 'Ada' });

    expectOk(await auth().sendCode({ email: 'ada@example.com' }));
  });

  it('logs an email that could not be sent, and answers as ever', async () => {
    const log = vi.spyOn(console, 'error').mockReturnValue(undefined);
    const down = new Error('Resend is down');
    const { fixtures, auth } = mailedApp({
      mailer: { send: () => Promise.reject(down) },
    });
    await fixtures.user({ name: 'Ada' });

    expectOk(await auth().sendCode({ email: 'ada@example.com' }));

    await vi.waitFor(() =>
      expect(log).toHaveBeenCalledWith('Emailing a code failed', down)
    );
    log.mockRestore();
  });

  it('is no use to another browser, which never heard the request', async () => {
    const { fixtures, auth, codeFor } = mailedApp();
    await fixtures.user({ name: 'Ada' });
    const { code } = await codeFor('ada@example.com');
    const theirs = await codeFor('ada@example.com');

    expect(
      await auth().signIn({ requestId: theirs.requestId, code })
    ).toMatchObject(WRONG);
    expect(await auth().signIn({ requestId: 'made-up', code })).toMatchObject(
      WRONG
    );
  });

  it('gives up on a code guessed at five times', async () => {
    const { fixtures, auth, codeFor } = mailedApp();
    await fixtures.user({ name: 'Ada' });
    const answer = await codeFor('ada@example.com');

    for (let i = 0; i < 5; i++) {
      await auth().signIn({ ...answer, code: '99999999' });
    }

    expect(await auth().signIn(answer)).toMatchObject(WRONG);
  });

  it('takes a mistyped code for no try at all', async () => {
    const { fixtures, auth, codeFor } = mailedApp();
    await fixtures.user({ name: 'Ada' });
    const answer = await codeFor('ada@example.com');

    for (let i = 0; i < 9; i++) await auth().signIn({ ...answer, code: '12' });

    expectOk(await auth().signIn(answer));
  });

  it('sends an email only so many, whoever asks and whether or not it has an account', async () => {
    const { fixtures, auth, sent } = mailedApp({
      codeThrottle: createMemoryThrottle({
        limit: 2,
        windowMs: 60_000,
        clock: () => new Date('2030-01-01T00:00:00.000Z'),
      }),
    });
    await fixtures.user({ name: 'Ada' });

    for (const email of ['ada@example.com', 'nobody@example.com']) {
      expectOk(await auth().sendCode({ email }));
      expectOk(await auth().sendCode({ email }));
      expect(await auth().sendCode({ email })).toEqual({
        ok: false,
        error: { type: 'TooManyAttempts' },
      });
    }
    await vi.waitFor(() => expect(sent).toHaveLength(2));
  });

  it('refuses what is no email', async () => {
    expect(await mailedApp().auth().sendCode({ email: 'ada' })).toMatchObject({
      ok: false,
      error: { type: 'InvalidInput', field: 'email' },
    });
  });
});

describe('joining with a code', () => {
  async function invited(overrides: Parameters<typeof createTestApp>[0] = {}) {
    const app = mailedApp(overrides);
    const ada = await app.fixtures.user({ name: 'Ada' });
    const { code: inviteCode } = await app.services().invites.create(ada);
    return {
      ...app,
      ada,
      inviteCode,
      join: async (email: string, input = {}) =>
        app.auth().join({
          inviteCode,
          name: 'Grace Hopper',
          ...(await app.codeFor(email, inviteCode)),
          ...input,
        }),
    };
  }

  it('makes an account for the email it proves, in a chat with whoever invited them', async () => {
    const { ada, auth, join } = await invited();

    const welcome = expectOk(await join(' Grace@Example.com '));

    expect(welcome.user).toMatchObject({
      name: 'Grace Hopper',
      email: 'grace@example.com',
    });
    expect(welcome.chat?.participantIds).toEqual(
      [ada.id, welcome.user.id].sort()
    );
    expect(await auth().authenticate(welcome.token)).toEqual(welcome.user);
  });

  it('works once per invite, and says so before it writes to anyone', async () => {
    const { auth, inviteCode, join, sent } = await invited();
    expectOk(await join('grace@example.com'));

    expect(
      await auth().sendCode({ email: 'linus@example.com', inviteCode })
    ).toEqual({ ok: false, error: { type: 'NotFound', entity: 'Invite' } });
    expect(sent).toHaveLength(1);
  });

  it('keeps the code for another try when the name will not do, or the invite is gone', async () => {
    const { auth, codeFor, inviteCode } = await invited();
    const answer = await codeFor('grace@example.com', inviteCode);
    const join = (input: object) =>
      auth().join({ inviteCode, name: 'Grace', ...answer, ...input });

    expect(await join({ name: ' ' })).toMatchObject({
      error: { type: 'InvalidInput', field: 'name' },
    });
    expect(await join({ inviteCode: 'invite9999999999999999' })).toMatchObject({
      error: { type: 'NotFound', entity: 'Invite' },
    });
    expectOk(await join({}));
  });

  it('makes no account without the right code', async () => {
    const { deps, join } = await invited();

    expect(await join('grace@example.com', { code: '99999999' })).toMatchObject(
      WRONG
    );
    expect(
      await deps.repositories.users.findCredentials(
        'grace@example.com' as Email
      )
    ).toBeNull();
  });

  it('signs in whoever had joined already, and keeps the invite for someone new', async () => {
    const { fixtures, join } = await invited();
    const grace = await fixtures.user({
      name: 'Grace',
      email: 'grace@example.com',
    });

    expect(expectOk(await join('grace@example.com'))).toMatchObject({
      user: grace,
      chat: null,
    });
    expectOk(await join('linus@example.com'));
  });

  it("lets an admin join by anyone's invite, as the code proves the email theirs", async () => {
    const { join } = await invited({ admins: ['grace@example.com' as Email] });

    expectOk(await join('grace@example.com'));
  });

  it('lets one invite write to only so many', async () => {
    const { auth, inviteCode } = await invited();
    const ask = (n: number) =>
      auth().sendCode({ email: `stranger-${n}@example.com`, inviteCode });

    for (let n = 0; n < 6; n++) expectOk(await ask(n));

    expect(await ask(6)).toEqual({
      ok: false,
      error: { type: 'TooManyAttempts' },
    });
  });

  it('signs nobody in who has not joined', async () => {
    const { auth, codeFor, inviteCode } = await invited();
    const answer = await codeFor('grace@example.com', inviteCode);

    expect(await auth().signIn(answer)).toMatchObject(WRONG);
  });
});

describe('login', () => {
  it('issues a token that authenticates the user', async () => {
    const { services, ada } = await appWithAda();

    const session = expectOk(
      await services().auth.login({
        email: '  ADA@example.com ',
        password: 'correct horse',
      })
    );

    expect(session.user).toEqual(ada);
    expect(await services().auth.authenticate(session.token)).toEqual(ada);
  });

  it.each([
    ['a wrong password', 'ada@example.com', 'battery staple'],
    ['an unknown email', 'nobody@example.com', 'correct horse'],
    ['a malformed email', 'ada', 'correct horse'],
  ])(
    'rejects %s without saying which part was wrong',
    async (_, email, password) => {
      const { services } = await appWithAda();

      expect(await services().auth.login({ email, password })).toEqual({
        ok: false,
        error: { type: 'InvalidCredentials' },
      });
    }
  );

  it('still checks a password when the email is unknown, so timing reveals nothing', async () => {
    const verify = vi.fn(fakePasswordHasher.verify);
    const { services } = createTestApp({
      passwords: { ...fakePasswordHasher, verify },
    });

    await services().auth.login({ email: 'nobody@example.com', password: 'x' });

    expect(verify).toHaveBeenCalledWith('x', null);
  });
});

describe('login throttling', () => {
  it('refuses an email that has been tried too often, without checking the password', async () => {
    const verify = vi.fn(fakePasswordHasher.verify);
    const attempt = vi.fn(() => false);
    const { services } = createTestApp({
      passwords: { ...fakePasswordHasher, verify },
      throttle: { attempt },
    });

    expect(
      await services().auth.login({
        email: ' ADA@example.com',
        password: 'correct horse',
      })
    ).toEqual({ ok: false, error: { type: 'TooManyAttempts' } });
    expect(attempt).toHaveBeenCalledWith('login:ada@example.com');
    expect(verify).not.toHaveBeenCalled();
  });
});

/** A clock the test moves by hand. */
function handClock(start = '2030-01-01T00:00:00.000Z') {
  let now = new Date(start).getTime();
  const clock: Clock = () => new Date(now);
  return {
    clock,
    advanceDays: (days: number) => (now += days * 24 * 60 * 60 * 1000),
  };
}

describe('signUp', () => {
  async function invited(overrides: Parameters<typeof createTestApp>[0] = {}) {
    const app = createTestApp(overrides);
    const ada = await app.fixtures.user({ name: 'Ada' });
    const invite = await app.services().invites.create(ada);
    const signUp = (input: Partial<Record<string, string>> = {}) =>
      app.services().auth.signUp({
        inviteCode: invite.code,
        name: 'Grace Hopper',
        email: 'grace@example.com',
        password: 'cobol-forever',
        ...input,
      });
    return { ...app, ada, invite, signUp };
  }

  it('starts a direct chat with whoever sent the invite, and tells them', async () => {
    const { services, ada, signUp } = await invited();
    const adaHears = nextEvent(services().chats.additions(ada));

    const welcome = expectOk(await signUp());

    expect(welcome.chat).toEqual({
      kind: 'direct',
      id: welcome.chat?.id,
      participantIds: [ada.id, welcome.user.id].sort(),
    });
    expect(await adaHears).toEqual({
      chat: welcome.chat,
      by: welcome.user.id,
      reason: 'invite-accepted',
    });
  });

  it("pushes the news to the inviter's browsers", async () => {
    const push = recordingPushSender();
    const { deps, ada, signUp } = await invited({ pushSender: push.sender });
    await deps.repositories.pushSubscriptions.save(
      ada.id,
      fakeBrowser('ada-phone')
    );

    const welcome = expectOk(await signUp());

    await vi.waitFor(() =>
      expect(push.sent).toEqual([
        {
          endpoint: fakeBrowser('ada-phone').endpoint,
          notification: {
            title: 'Grace Hopper joined Msgr',
            body: 'They used your invite. Say hello!',
            chatId: welcome.chat?.id,
          },
          unread: 0,
        },
      ])
    );
  });

  it('starts no chat for the very first account, which nobody invited', async () => {
    const app = createTestApp();
    const code = 'first0000000000000000x' as InviteCode;
    await app.deps.repositories.invites.create(
      newInvite(code, null, app.deps.clock())
    );

    const welcome = expectOk(
      await app.services().auth.signUp({
        inviteCode: code,
        name: 'Ada',
        email: 'ada@example.com',
        password: 'difference-engine',
      })
    );

    expect(welcome.chat).toBeNull();
  });

  it('creates the account and signs it in', async () => {
    const { services, signUp } = await invited();

    const session = expectOk(await signUp({ email: ' Grace@Example.com ' }));

    expect(session.user).toMatchObject({
      name: 'Grace Hopper',
      email: 'grace@example.com',
    });
    expect(await services().auth.authenticate(session.token)).toEqual(
      session.user
    );
    expect(
      expectOk(
        await services().auth.login({
          email: 'grace@example.com',
          password: 'cobol-forever',
        })
      ).user
    ).toEqual(session.user);
  });

  it('works once per invite', async () => {
    const { signUp } = await invited();
    expectOk(await signUp());

    expect(await signUp({ email: 'linus@example.com' })).toEqual({
      ok: false,
      error: { type: 'NotFound', entity: 'Invite' },
    });
  });

  it('refuses an invite after a week', async () => {
    const { clock, advanceDays } = handClock();
    const { signUp } = await invited({ clock });

    advanceDays(8);

    expect(await signUp()).toEqual({
      ok: false,
      error: { type: 'NotFound', entity: 'Invite' },
    });
  });

  it('turns away a made-up invite before spending any effort hashing', async () => {
    const hash = vi.fn(fakePasswordHasher.hash);
    const { signUp } = await invited({
      passwords: { ...fakePasswordHasher, hash },
    });

    for (const inviteCode of ['made-up', 'invite9999999999999999']) {
      expect(await signUp({ inviteCode })).toEqual({
        ok: false,
        error: { type: 'NotFound', entity: 'Invite' },
      });
    }
    expect(hash).not.toHaveBeenCalled();
  });

  it("keeps an admin's email for an invite from the command line, which nobody sent", async () => {
    const { deps, signUp } = await invited({
      admins: ['ada@example.com' as Email, 'grace@example.com' as Email],
    });

    // Not even an admin's own invite: it's whoever holds it who signs up. The
    // same answer as for a taken email, so it tells nobody who the admins are.
    expect(await signUp({ email: 'Grace@Example.com' })).toEqual(
      await signUp({ email: 'ada@example.com' })
    );
    expect(await signUp({ email: 'Grace@Example.com' })).toMatchObject({
      ok: false,
      error: { type: 'InvalidInput', field: 'email' },
    });

    const inviteCode = 'terminal00000000000000' as InviteCode;
    await deps.repositories.invites.create(
      newInvite(inviteCode, null, deps.clock())
    );
    expectOk(await signUp({ inviteCode }));
  });

  it('says so when the email already has an account, and keeps the invite', async () => {
    const { signUp, fixtures } = await invited();
    await fixtures.user({ name: 'Grace', email: 'grace@example.com' });

    expect(await signUp()).toEqual({
      ok: false,
      error: {
        type: 'InvalidInput',
        field: 'email',
        reason: 'Someone already signed up with this email',
      },
    });
    expect((await signUp({ email: 'hopper@example.com' })).ok).toBe(true);
  });

  it.each([
    ['name', { name: '  ' }],
    ['email', { email: 'grace' }],
    ['password', { password: 'short' }],
  ])('checks the %s', async (field, input) => {
    const { signUp } = await invited();

    expect(await signUp(input)).toMatchObject({
      ok: false,
      error: { type: 'InvalidInput', field },
    });
  });
});

it('login refuses whoever joined without a password, whatever they try', async () => {
  const { services, fixtures } = createTestApp();
  await fixtures.user({ name: 'Ada', passwordHash: null });

  for (const password of ['', 'null', 'correct horse']) {
    expect(
      await services().auth.login({ email: 'ada@example.com', password })
    ).toEqual({ ok: false, error: { type: 'InvalidCredentials' } });
  }
});

describe('authenticate', () => {
  it('treats a missing, malformed, foreign or orphaned token as anonymous', async () => {
    const { services, deps, ada } = await appWithAda();
    const foreign = createJwtTokenService({
      secret: 'someone-elses-secret-of-32-characters',
      ttlSeconds: 60,
    });
    const auth = services().auth;

    expect(await auth.authenticate(undefined)).toBeNull();
    expect(await auth.authenticate('not.a.token')).toBeNull();
    expect(
      await auth.authenticate(
        await foreign.issue({ user: ada, sessionVersion: 0 })
      )
    ).toBeNull();
    expect(
      await auth.authenticate(
        await deps.tokens.issue({
          user: { ...ada, id: UserId('deleted') },
          sessionVersion: 0,
        })
      )
    ).toBeNull();
  });
});
