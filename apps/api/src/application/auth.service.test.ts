import { describe, expect, it, vi } from 'vitest';
import type { Joining } from './auth.service.js';
import type { Clock } from './ports.js';
import { UserId, type Email } from '../domain/user.js';
import { createMemoryThrottle } from '../infrastructure/throttle.js';
import { createJwtTokenService } from '../infrastructure/token-service.js';
import { invalidInput } from '../domain/errors.js';
import { newInvite, type InviteCode } from '../domain/invite.js';
import { err } from '../domain/result.js';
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
    codeFor: async (email: string, joining?: Joining) => {
      const before = mail.sent.length;
      const requestId = expectOk(await auth().sendCode({ email, joining }));
      await afterAnswers();
      expect(mail.sent.length).toBe(before + 1);
      const code = /^\d{8}$/m.exec(mail.sent.at(-1)?.text ?? '')?.[0] ?? '';
      return { requestId, code };
    },
  };
}

/** Mail goes only once its asker has been answered. */
const afterAnswers = () => new Promise((resolve) => setImmediate(resolve));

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
    const { deps, fixtures, auth, codeFor, sent } = mailedApp();
    const save = vi.spyOn(deps.repositories.emailCodes, 'save');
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
    await afterAnswers();
    expect(sent).toHaveLength(1);
    // Trying a code takes as long too, since there's a request to look up.
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('takes no longer when there is someone to write to', async () => {
    const never = new Promise<never>(() => undefined);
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

  it('says that no mail can go to an address, but not which, nor as an error of ours', async () => {
    const error = vi.spyOn(console, 'error').mockReturnValue(undefined);
    const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);
    const send = vi.fn(async () => err(invalidInput('email', 'No such place')));
    const { fixtures, auth } = mailedApp({ mailer: { send } });
    await fixtures.user({ name: 'Ada' });

    expectOk(await auth().sendCode({ email: 'ada@example.com' }));

    await vi.waitFor(() =>
      expect(warn.mock.calls).toEqual([['No mail can go to an address']])
    );
    expect(error).not.toHaveBeenCalled();
    vi.restoreAllMocks();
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
      mailThrottle: createMemoryThrottle({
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
  const GONE = { ok: false, error: { type: 'NotFound', entity: 'Invite' } };

  async function invited(overrides: Parameters<typeof createTestApp>[0] = {}) {
    const app = mailedApp(overrides);
    const ada = await app.fixtures.user({ name: 'Ada' });
    const { code: inviteCode } = await app.services().invites.create(ada);
    const joining = { inviteCode, name: 'Grace Hopper' };
    return {
      ...app,
      ada,
      joining,
      join: async (email: string, input = {}) =>
        app.auth().join({
          ...joining,
          ...(await app.codeFor(email, joining)),
          ...input,
        }),
    };
  }

  it('makes an account for the email it proves, and signs it in', async () => {
    const { auth, join } = await invited();

    const welcome = expectOk(await join(' Grace@Example.com '));

    expect(welcome.user).toMatchObject({
      name: 'Grace Hopper',
      email: 'grace@example.com',
    });
    expect(await auth().authenticate(welcome.token)).toEqual(welcome.user);
  });

  it('starts a direct chat with whoever sent the invite, and tells them', async () => {
    const { services, ada, join } = await invited();
    const adaHears = nextEvent(services().chats.additions(ada));

    const welcome = expectOk(await join('grace@example.com'));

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
    const { deps, ada, join } = await invited({ pushSender: push.sender });
    await deps.repositories.pushSubscriptions.save(
      ada.id,
      fakeBrowser('ada-phone')
    );

    const welcome = expectOk(await join('grace@example.com'));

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
    const { deps, join } = await invited();
    const inviteCode = 'first0000000000000000x' as InviteCode;
    await deps.repositories.invites.create(
      newInvite(inviteCode, null, deps.clock())
    );

    const welcome = expectOk(await join('linus@example.com', { inviteCode }));

    expect(welcome.chat).toBeNull();
  });

  it('works once per invite, and says so before it writes to anyone', async () => {
    const { auth, joining, join, sent } = await invited();
    expectOk(await join('grace@example.com'));

    expect(
      await auth().sendCode({ email: 'linus@example.com', joining })
    ).toEqual(GONE);
    await afterAnswers();
    expect(sent).toHaveLength(1);
  });

  it('lets in only the email an invite was sent to', async () => {
    const { deps, ada, auth, joining, join, codeFor, sent } = await invited();
    const inviteCode = 'emailed00000000000000x' as InviteCode;
    await deps.repositories.invites.create(
      newInvite(inviteCode, ada.id, deps.clock(), 'grace@example.com' as Email)
    );

    expect(
      await auth().sendCode({
        email: 'linus@example.com',
        joining: { ...joining, inviteCode },
      })
    ).toMatchObject({
      ok: false,
      error: { type: 'InvalidInput', field: 'email' },
    });
    await afterAnswers();
    expect(sent).toEqual([]);
    // Nor with a code asked for with another invite.
    const linuses = await codeFor('linus@example.com', joining);
    expect(await auth().join({ ...joining, ...linuses, inviteCode })).toEqual(
      GONE
    );

    const { user } = expectOk(await join('grace@example.com', { inviteCode }));
    expect(user.email).toBe('grace@example.com');
  });

  it('refuses an invite after a week, and a made-up one', async () => {
    const { clock, advanceDays } = handClock();
    const { auth, joining } = await invited({ clock });
    advanceDays(8);

    for (const inviteCode of [
      joining.inviteCode,
      'made-up',
      'invite9999999999999999',
    ]) {
      expect(
        await auth().sendCode({
          email: 'grace@example.com',
          joining: { ...joining, inviteCode },
        })
      ).toEqual(GONE);
    }
  });

  it('writes to nobody whose name will not do', async () => {
    const { auth, joining, sent } = await invited();

    expect(
      await auth().sendCode({
        email: 'grace@example.com',
        joining: { ...joining, name: '  ' },
      })
    ).toMatchObject({
      ok: false,
      error: { type: 'InvalidInput', field: 'name' },
    });
    await afterAnswers();
    expect(sent).toEqual([]);
  });

  it('keeps the code for another try when the name will not do, or the invite is gone', async () => {
    const { auth, codeFor, joining } = await invited();
    const answer = await codeFor('grace@example.com', joining);
    const join = (input: object) =>
      auth().join({ ...joining, ...answer, ...input });

    expect(await join({ name: ' ' })).toMatchObject({
      error: { type: 'InvalidInput', field: 'name' },
    });
    expect(await join({ inviteCode: 'invite9999999999999999' })).toEqual(GONE);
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

  it('lets one invite write to only so many', async () => {
    const { auth, joining } = await invited();
    const ask = (n: number) =>
      auth().sendCode({ email: `stranger-${n}@example.com`, joining });

    for (let n = 0; n < 6; n++) expectOk(await ask(n));

    expect(await ask(6)).toEqual({
      ok: false,
      error: { type: 'TooManyAttempts' },
    });
  });

  it('signs nobody in who has not joined', async () => {
    const { auth, codeFor, joining } = await invited();
    const answer = await codeFor('grace@example.com', joining);

    expect(await auth().signIn(answer)).toMatchObject(WRONG);
  });

  it('is the only way in: nobody joins on their word for an email', async () => {
    const { auth } = await invited();

    expect(auth().signUp()).toMatchObject({
      ok: false,
      error: {
        type: 'InvalidInput',
        reason: expect.stringContaining('Reload'),
      },
    });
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

it('login refuses whoever joined without a password, whatever they try', async () => {
  const { services, fixtures } = createTestApp();
  await fixtures.user({ name: 'Ada' });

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
