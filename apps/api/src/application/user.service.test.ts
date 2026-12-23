import { describe, expect, it, vi } from 'vitest';
import { SearchTerm, type Email } from '../domain/user.js';
import {
  codeFor,
  createTestApp,
  expectOk,
  nextEvent,
  recordingMailer,
} from '../testing/harness.js';
import { pictureInput } from '../testing/pictures.js';

describe('user search', () => {
  it('finds people by name or email, the viewer too', async () => {
    const { fixtures, services } = createTestApp();
    const ada = await fixtures.user({ name: 'Ada Lovelace' });
    const adam = await fixtures.user({ name: 'Adam Smith' });
    const grace = await fixtures.user({
      name: 'Grace',
      email: 'grace@adastra.io',
    });

    expect(expectOk(await services().users.search(ada, ' ada '))).toEqual([
      ada,
      adam,
      grace,
    ]);
  });

  it('caps the number of results', async () => {
    const { fixtures, services } = createTestApp();
    const viewer = await fixtures.user({ name: 'Viewer' });
    for (let i = 0; i < SearchTerm.RESULT_LIMIT + 5; i++) {
      await fixtures.user({ name: `Person ${String(i).padStart(2, '0')}` });
    }

    const found = expectOk(await services().users.search(viewer, 'person'));

    expect(found).toHaveLength(SearchTerm.RESULT_LIMIT);
  });

  it('rejects a blank query', async () => {
    const { fixtures, services } = createTestApp();
    const viewer = await fixtures.user({ name: 'Viewer' });

    expect(await services().users.search(viewer, '   ')).toMatchObject({
      ok: false,
      error: { type: 'InvalidInput', field: 'query' },
    });
  });
});

describe("changing someone's email", () => {
  /** Ada runs Msgr; Grace typed an email that isn't hers. */
  async function graceMadeOneUp() {
    const mail = recordingMailer();
    const app = createTestApp({
      admins: ['ada@example.com', 'ada@example.org'] as Email[],
      mailer: mail.mailer,
    });
    const ada = await app.fixtures.user({ name: 'Ada' });
    const grace = await app.fixtures.user({
      name: 'Grace',
      email: 'made-up@example.com',
    });
    const admin = app.services().admin.admit(ada);
    if (!admin) throw new Error('Ada is an admin');
    const change = (email: string, userId: string = grace.id) =>
      app.services().users.changeEmail(admin, userId, email);
    return { ...app, sent: mail.sent, ada, grace, change };
  }

  it('sends their codes there from then on, and leaves them signed in', async () => {
    const { services, tokenFor, sent, grace, change } = await graceMadeOneUp();
    const { auth } = services();
    const session = await tokenFor(grace);
    const old = expectOk(await auth.sendCode({ email: grace.email }));

    const changed = expectOk(await change(' Grace@Example.com '));

    expect(changed).toEqual({ ...grace, email: 'grace@example.com' });
    expect(await services().auth.authenticate(session)).toEqual(changed);
    // Whoever has the address she made up can't come in with its code.
    expect(
      await auth.signIn({ requestId: old, code: codeFor(old) })
    ).toMatchObject({ ok: false });
    const requestId = expectOk(await auth.sendCode({ email: changed.email }));
    expect(
      expectOk(await auth.signIn({ requestId, code: codeFor(requestId) })).user
    ).toEqual(changed);
    await vi.waitFor(() =>
      expect(sent.map(({ to }) => to)).toEqual([grace.email, changed.email])
    );
  });

  it('never takes an admin off the list by it', async () => {
    const { services, ada, change } = await graceMadeOneUp();

    expect(await change('typo@example.com', ada.id)).toMatchObject({
      ok: false,
      error: { type: 'InvalidInput', field: 'email' },
    });

    const moved = expectOk(await change('ada@example.org', ada.id));
    expect(services().admin.admit(moved)).toEqual(moved);
  });

  it("refuses someone else's, one that is none, and someone who isn't here", async () => {
    const { deps, ada, grace, change } = await graceMadeOneUp();

    for (const email of [ada.email, 'grace']) {
      expect(await change(email)).toMatchObject({
        ok: false,
        error: { type: 'InvalidInput', field: 'email' },
      });
    }
    expect(await change('grace@example.com', 'nobody')).toEqual({
      ok: false,
      error: { type: 'NotFound', entity: 'User' },
    });
    expect(await deps.repositories.users.findByIds([grace.id])).toEqual([
      grace,
    ]);
  });
});

describe('updating a profile', () => {
  it('saves a new name and picture, and taking the picture away', async () => {
    const { fixtures, services } = createTestApp();
    const ada = await fixtures.user({ name: 'Ada' });

    const updated = expectOk(
      await services().users.updateProfile(ada, {
        name: ' Countess ',
        avatar: pictureInput(64, 64),
      })
    );

    expect(updated).toMatchObject({
      id: ada.id,
      name: 'Countess',
      avatar: { width: 64, height: 64 },
    });
    expect(
      expectOk(
        await services().users.updateProfile(updated, {
          name: 'Countess',
          avatar: null,
        })
      )
    ).toEqual({ ...ada, name: 'Countess', avatar: null });
  });

  it('refuses a bad name or picture and changes nothing', async () => {
    const { fixtures, services, deps } = createTestApp();
    const ada = await fixtures.user({ name: 'Ada' });

    for (const input of [
      { name: '  ', avatar: null },
      { name: 'Ada', avatar: pictureInput(32, 32) },
    ]) {
      expect(await services().users.updateProfile(ada, input)).toMatchObject({
        ok: false,
        error: { type: 'InvalidInput' },
      });
    }
    expect(await deps.repositories.users.findByIds([ada.id])).toEqual([ada]);
  });

  it('tells everyone who shares a chat with them, and them, at once', async () => {
    const { fixtures, services } = createTestApp();
    const ada = await fixtures.user({ name: 'Ada' });
    const grace = await fixtures.user({ name: 'Grace' });
    const linus = await fixtures.user({ name: 'Linus' });
    await fixtures.groupChat('Pioneers', [ada, grace]);
    const toAda = nextEvent(services().users.profileChanges(ada));
    const toGrace = nextEvent(services().users.profileChanges(grace));
    const toLinus = nextEvent(services().users.profileChanges(linus));

    const updated = expectOk(
      await services().users.updateProfile(ada, {
        name: 'Countess',
        avatar: null,
      })
    );

    expect(await toAda).toEqual(updated);
    expect(await toGrace).toEqual(updated);
    expect(await toLinus).toBe('nothing');
  });
});
