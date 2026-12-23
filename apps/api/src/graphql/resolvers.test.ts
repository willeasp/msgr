import { graphql, parse, subscribe, type ExecutionResult } from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import type { Dependencies } from '../application/ports.js';
import { GiphyMedia, type Gif } from '../domain/gif.js';
import type { Url } from '../domain/link.js';
import type { Email, User } from '../domain/user.js';
import {
  recordingMailer,
  codeFor,
  createTestApp,
  fakeBrowser,
  fakeGiphy,
  fakeHash,
  fakeLinkPreviewer,
  fakeStorageGauge,
  nextEvent,
  TEST_PUSH_KEY,
} from '../testing/harness.js';
import { createContext } from './context.js';
import { toBase64 } from '@msgr/media';
import { exampleMovie, movieInput } from '../testing/movies.js';
import { soundInput } from '../testing/sounds.js';
import { examplePicture, pictureInput } from '../testing/pictures.js';
import { schema } from './server.js';

type TestApp = ReturnType<typeof createTestApp>;

async function contextFor(app: TestApp, viewer?: User) {
  const token = viewer ? await app.tokenFor(viewer) : undefined;
  const cookie = { set: vi.fn(), clear: vi.fn() };
  return createContext(app.deps, { token, cookie, cache: true });
}

async function execute(
  app: TestApp,
  source: string,
  { as, variables }: { as?: User; variables?: Record<string, unknown> } = {}
) {
  const contextValue = await contextFor(app, as);
  const result = await graphql({
    schema,
    source,
    variableValues: variables,
    contextValue,
  });
  return { ...result, cookie: contextValue.cookie };
}

const codeOf = (result: ExecutionResult) =>
  result.errors?.[0]?.extensions['code'];

async function feed(app: TestApp, viewer: User, query: string) {
  const stream = await subscribe({
    schema,
    document: parse(query),
    contextValue: await contextFor(app, viewer),
  });
  if (!(Symbol.asyncIterator in stream)) throw new Error('not a stream');
  return stream;
}

async function world(overrides: Partial<Dependencies> = {}) {
  const app = createTestApp(overrides);
  const ada = await app.fixtures.user({
    name: 'Ada',
    email: 'ada@example.com',
    passwordHash: fakeHash('secret'),
  });
  const grace = await app.fixtures.user({ name: 'Grace' });
  const linus = await app.fixtures.user({ name: 'Linus' });
  const team = await app.fixtures.groupChat('Team', [ada, grace, linus]);
  const services = app.services();
  const direct = await services.chats.openDirect(ada, grace.id);
  if (!direct.ok) throw new Error('setup');
  return { app, ada, grace, linus, team, direct: direct.value };
}

describe('authentication', () => {
  it('knows who is asking', async () => {
    const { app, ada } = await world();
    const me = '{ me { name } }';

    expect((await execute(app, me)).data).toEqual({ me: null });
    expect((await execute(app, me, { as: ada })).data).toEqual({
      me: { name: 'Ada' },
    });
  });

  it('keeps everything else behind sign-in', async () => {
    const { app } = await world();

    expect(codeOf(await execute(app, '{ chats { id } }'))).toBe(
      'UNAUTHENTICATED'
    );
  });

  it('logs in by setting the session cookie', async () => {
    const { app } = await world();

    const result = await execute(
      app,
      'mutation { login(email: "ada@example.com", password: "secret") { token user { name } } }'
    );

    expect(result.data?.['login']).toMatchObject({ user: { name: 'Ada' } });
    expect(result.cookie.set).toHaveBeenCalledWith(
      (result.data?.['login'] as { token: string }).token
    );
  });

  it('turns away a bad password without setting a cookie', async () => {
    const { app } = await world();

    const result = await execute(
      app,
      'mutation { login(email: "ada@example.com", password: "guess") { token } }'
    );

    expect(result.errors?.[0]?.message).toBe('Invalid email or password');
    expect(codeOf(result)).toBe('UNAUTHENTICATED');
    expect(result.cookie.set).not.toHaveBeenCalled();
  });

  it('logs out by clearing the session cookie', async () => {
    const { app, ada } = await world();

    const result = await execute(app, 'mutation { logout }', { as: ada });

    expect(result.data).toEqual({ logout: true });
    expect(result.cookie.clear).toHaveBeenCalled();
  });
});

describe('invites', () => {
  const JOIN = `
    mutation ($input: JoinInput!) {
      join(input: $input) { token user { name } chat { title } }
    }
  `;
  /** Margaret joins with an invite, by the code emailed to her. */
  const join = async (app: TestApp, inviteCode: string) => {
    const joining = { inviteCode, name: 'Margaret' };
    const asked = await execute(
      app,
      'mutation ($input: SendCodeInput!) { sendCode(input: $input) }',
      { variables: { input: { email: 'margaret@example.com', joining } } }
    );
    if (asked.errors) return asked;
    const requestId = asked.data?.['sendCode'] as string;
    return execute(app, JOIN, {
      variables: { input: { ...joining, requestId, code: codeFor(requestId) } },
    });
  };

  it('lets a member invite someone, who joins into a session cookie', async () => {
    const { app, ada } = await world();

    const invite = await execute(
      app,
      'mutation { createInvite { code expiresAt } }',
      { as: ada }
    );
    const code = (invite.data?.['createInvite'] as { code: string }).code;
    const joined = await join(app, code);

    expect(invite.data?.['createInvite']).toEqual({
      code,
      expiresAt: expect.any(String),
    });
    expect(joined.data?.['join']).toMatchObject({
      user: { name: 'Margaret' },
      chat: { title: 'Ada' },
    });
    expect(joined.cookie.set).toHaveBeenCalledWith(
      (joined.data?.['join'] as { token: string }).token
    );
  });

  it('tells the inviter, live, who joined', async () => {
    const { app, ada } = await world();
    const { code } = await app.services().invites.create(ada);
    const toAda = nextEvent(
      await feed(
        app,
        ada,
        'subscription { chatAdded { reason by { name } chat { title } } }'
      )
    );

    await join(app, code);

    expect(await toAda).toEqual({
      data: {
        chatAdded: {
          reason: 'INVITE_ACCEPTED',
          by: { name: 'Margaret' },
          chat: { title: 'Margaret' },
        },
      },
    });
  });

  it('keeps inviting behind sign-in', async () => {
    const { app } = await world();

    for (const operation of [
      'mutation { createInvite { code } }',
      'mutation { emailInvite(email: "linus@example.com") }',
    ]) {
      expect(codeOf(await execute(app, operation))).toBe('UNAUTHENTICATED');
    }
  });

  it('reports a spent invite as not found, without a cookie', async () => {
    const { app, ada } = await world();
    const { code } = await app.services().invites.create(ada);
    await join(app, code);

    const again = await join(app, code);

    expect(codeOf(again)).toBe('NOT_FOUND');
    expect(again.cookie.set).not.toHaveBeenCalled();
  });

  it('tells anyone, before they fill in the form, whether an invite is spent', async () => {
    const { app, ada } = await world();
    const { code } = await app.services().invites.create(ada);
    const ask = () =>
      execute(app, 'query ($code: String!) { inviteRedeemable(code: $code) }', {
        variables: { code },
      });

    expect((await ask()).data).toEqual({ inviteRedeemable: true });
    await join(app, code);
    expect((await ask()).data).toEqual({ inviteRedeemable: false });
  });

  it('tells whoever holds an emailed invite which email it lets in', async () => {
    const mail = recordingMailer();
    const { app, ada } = await world({ mailer: mail.mailer });
    const open = await app.services().invites.create(ada);
    const { data } = await execute(
      app,
      'mutation { emailInvite(email: " Rosa@example.com") }',
      { as: ada }
    );
    expect(data).toEqual({ emailInvite: 'rosa@example.com' });
    const emailed = /invite\/(\S+)/.exec(mail.sent[0]?.text ?? '')?.[1] ?? '';

    for (const [code, email] of [
      [emailed, 'rosa@example.com'],
      [open.code, null],
      ['made-up', null],
    ]) {
      const asked = await execute(
        app,
        'query ($code: String!) { inviteEmail(code: $code) }',
        { variables: { code } }
      );
      expect(asked.data).toEqual({ inviteEmail: email });
    }
  });
});

describe('codes by email', () => {
  it('sign someone in, and keep their session in the cookie', async () => {
    const { app, ada } = await world();
    const asked = await execute(
      app,
      'mutation ($input: SendCodeInput!) { sendCode(input: $input) }',
      { variables: { input: { email: ada.email } } }
    );
    const requestId = asked.data?.['sendCode'] as string;
    const signIn = (code: string) =>
      execute(
        app,
        `mutation ($input: SignInInput!) {
          signIn(input: $input) { token user { name } }
        }`,
        { variables: { input: { requestId, code } } }
      );

    const wrong = await signIn('99999999');
    const right = await signIn(codeFor(requestId));

    expect(codeOf(wrong)).toBe('BAD_USER_INPUT');
    expect(wrong.cookie.set).not.toHaveBeenCalled();
    const session = right.data?.['signIn'] as { token: string };
    expect(session).toMatchObject({ user: { name: 'Ada' } });
    expect(right.cookie.set).toHaveBeenCalledWith(session.token);
  });
});

describe("changing someone's email", () => {
  const CHANGE = `mutation ($userId: ID!) {
    changeEmail(userId: $userId, email: "hopper@example.com") { name email }
  }`;

  it('is for an admin, and nobody else, signed in or not', async () => {
    const { app, ada, grace } = await world({
      admins: ['ada@example.com' as Email],
    });
    const variables = { userId: grace.id };
    const save = vi.spyOn(app.deps.repositories.users, 'saveEmail');

    for (const as of [grace, undefined]) {
      expect((await execute(app, CHANGE, { as, variables })).data).toEqual({
        changeEmail: null,
      });
    }
    expect(save).not.toHaveBeenCalled();

    expect((await execute(app, CHANGE, { as: ada, variables })).data).toEqual({
      changeEmail: { name: grace.name, email: 'hopper@example.com' },
    });
  });
});

describe('sign-in links', () => {
  const CREATE = `mutation ($userId: ID!) {
    createSignInLink(userId: $userId) { code expiresAt }
  }`;
  const USE = `mutation ($code: String!) {
    useSignInLink(code: $code) { token user { name } }
  }`;
  const adaRuns = () => world({ admins: ['ada@example.com' as Email] });

  it('let an admin send someone a way in', async () => {
    const { app, ada, grace } = await adaRuns();

    const made = await execute(app, CREATE, {
      as: ada,
      variables: { userId: grace.id },
    });
    const { code } = made.data?.['createSignInLink'] as { code: string };
    const whose = await execute(
      app,
      'query ($code: String!) { signInLinkUser(code: $code) { name email } }',
      { variables: { code } }
    );
    const used = await execute(app, USE, { variables: { code } });

    expect(whose.data?.['signInLinkUser']).toEqual({
      name: grace.name,
      email: grace.email,
    });
    const session = used.data?.['useSignInLink'] as { token: string };
    expect(session).toMatchObject({ user: { name: grace.name } });
    expect(used.cookie.set).toHaveBeenCalledWith(session.token);
    const again = await execute(app, USE, { variables: { code } });
    expect(codeOf(again)).toBe('NOT_FOUND');
    expect(again.cookie.set).not.toHaveBeenCalled();
  });

  it('are made by nobody but an admin, signed in or not', async () => {
    const { app, ada, grace } = await adaRuns();
    const save = vi.spyOn(app.deps.repositories.signInLinks, 'save');

    for (const as of [grace, undefined]) {
      for (const field of ['createSignInLink', 'createPasswordReset']) {
        const made = await execute(
          app,
          `mutation ($userId: ID!) { ${field}(userId: $userId) { code } }`,
          { as, variables: { userId: ada.id } }
        );
        expect(made.data).toEqual({ [field]: null });
      }
    }
    expect(save).not.toHaveBeenCalled();
  });

  it('still work for an app from when they reset a password', async () => {
    const { app, ada, grace } = await adaRuns();

    const made = await execute(
      app,
      'mutation ($id: ID!) { createPasswordReset(userId: $id) { code } }',
      { as: ada, variables: { id: grace.id } }
    );
    const { code } = made.data?.['createPasswordReset'] as { code: string };
    const whose = await execute(
      app,
      'query ($code: String!) { passwordResetUser(code: $code) { name } }',
      { variables: { code } }
    );
    const used = await execute(
      app,
      `mutation ($code: String!) {
        resetPassword(code: $code, password: "nanoseconds") { user { name } }
      }`,
      { variables: { code } }
    );

    expect(whose.data?.['passwordResetUser']).toEqual({ name: grace.name });
    expect(used.data?.['resetPassword']).toEqual({
      user: { name: grace.name },
    });
  });
});

describe('channels', () => {
  it('joins by name, titled with a #, and leaves again', async () => {
    const { app, ada } = await world();

    const joined = await execute(
      app,
      'mutation { joinChannel(name: "Book Club") { id kind title } }',
      { as: ada }
    );
    const chat = joined.data?.['joinChannel'] as { id: string };
    const left = await execute(
      app,
      'mutation ($id: ID!) { leaveChannel(chatId: $id) }',
      { as: ada, variables: { id: chat.id } }
    );

    expect(joined.data?.['joinChannel']).toEqual({
      id: chat.id,
      kind: 'CHANNEL',
      title: '#book-club',
    });
    expect(left.data).toEqual({ leaveChannel: true });
  });

  it('adds people to a channel, and tells them who did', async () => {
    const { app, ada, grace } = await world();
    const books = await app.services().chats.joinChannel(ada, 'books');
    if (!books.ok) throw new Error('setup');
    const toGrace = nextEvent(
      await feed(
        app,
        grace,
        'subscription { chatAdded { reason by { name } chat { title } } }'
      )
    );

    const added = await execute(
      app,
      'mutation ($id: ID!, $people: [ID!]!) { addToChannel(chatId: $id, userIds: $people) { participants { name } } }',
      { as: ada, variables: { id: books.value.id, people: [grace.id] } }
    );

    expect(added.data).toEqual({
      addToChannel: { participants: [{ name: 'Ada' }, { name: 'Grace' }] },
    });
    expect(await toGrace).toEqual({
      data: {
        chatAdded: {
          reason: 'ADDED_TO_CHANNEL',
          by: { name: 'Ada' },
          chat: { title: '#books' },
        },
      },
    });
  });

  it("lists every channel without letting anyone read the ones they haven't joined", async () => {
    const { app, ada, grace } = await world();
    await app.services().chats.joinChannel(grace, 'general');
    await app.services().chats.joinChannel(grace, 'books');
    await app.services().chats.joinChannel(ada, 'books');

    const result = await execute(
      app,
      '{ channels { name participantCount joined } }',
      { as: ada }
    );

    expect(result.data).toEqual({
      channels: [
        { name: 'books', participantCount: 2, joined: true },
        { name: 'general', participantCount: 1, joined: false },
      ],
    });
  });

  it('says what kind each chat is', async () => {
    const { app, ada } = await world();

    const result = await execute(app, '{ chats { kind } }', { as: ada });

    expect(result.data).toEqual({
      chats: expect.arrayContaining([{ kind: 'DIRECT' }, { kind: 'GROUP' }]),
    });
  });
});

describe('profiles', () => {
  const update = `mutation ($name: String!, $avatar: PictureInput) {
    updateProfile(input: { name: $name, avatar: $avatar }) {
      name
      avatar { width height bits }
    }
  }`;

  it("changes the viewer's name and picture, and takes the picture away", async () => {
    const { app, ada } = await world();
    const avatar = pictureInput(64, 64);

    const saved = await execute(app, update, {
      as: ada,
      variables: { name: 'Countess', avatar },
    });

    expect(saved.data).toEqual({
      updateProfile: {
        name: 'Countess',
        avatar: { width: 64, height: 64, bits: expect.any(String) },
      },
    });
    const removed = await execute(app, update, {
      as: ada,
      variables: { name: 'Countess', avatar: null },
    });
    expect(removed.data).toEqual({
      updateProfile: { name: 'Countess', avatar: null },
    });
  });

  it('rejects a picture of the wrong size as bad input, and anyone signed out', async () => {
    const { app, ada } = await world();
    const variables = { name: 'Ada', avatar: pictureInput(32, 32) };

    const result = await execute(app, update, { as: ada, variables });

    expect(codeOf(result)).toBe('BAD_USER_INPUT');
    expect(result.errors?.[0]?.extensions['field']).toBe('avatar');
    expect(codeOf(await execute(app, update, { variables }))).toBe(
      'UNAUTHENTICATED'
    );
  });

  it('streams the change to everyone who shares a chat', async () => {
    const { app, ada, grace } = await world();
    const toGrace = nextEvent(
      await feed(app, grace, 'subscription { profileChanged { id name } }')
    );

    await execute(app, update, {
      as: ada,
      variables: { name: 'Countess', avatar: null },
    });

    expect(await toGrace).toEqual({
      data: { profileChanged: { id: ada.id, name: 'Countess' } },
    });
  });
});

describe('throttling', () => {
  it('reports a throttled login as too many requests', async () => {
    const app = createTestApp({ throttle: { attempt: () => false } });

    const result = await execute(
      app,
      'mutation { login(email: "ada@example.com", password: "secret") { token } }'
    );

    expect(codeOf(result)).toBe('TOO_MANY_REQUESTS');
    expect(result.errors?.[0]?.message).toBe(
      'Too many attempts. Wait a while and try again.'
    );
  });
});

describe('chats', () => {
  it('titles a direct chat after the other person, from each side', async () => {
    const { app, ada, grace, direct } = await world();
    const query = 'query ($id: ID!) { chat(id: $id) { title } }';
    const variables = { id: direct.id };

    expect((await execute(app, query, { as: ada, variables })).data).toEqual({
      chat: { title: 'Grace' },
    });
    expect((await execute(app, query, { as: grace, variables })).data).toEqual({
      chat: { title: 'Ada' },
    });
  });

  it('names the other person in a direct chat, and nobody in a group', async () => {
    const { app, ada, grace, team, direct } = await world();
    const query = 'query ($id: ID!) { chat(id: $id) { counterpart { name } } }';

    expect(
      (await execute(app, query, { as: ada, variables: { id: direct.id } }))
        .data
    ).toEqual({ chat: { counterpart: { name: 'Grace' } } });
    expect(
      (await execute(app, query, { as: grace, variables: { id: direct.id } }))
        .data
    ).toEqual({ chat: { counterpart: { name: 'Ada' } } });
    expect(
      (await execute(app, query, { as: ada, variables: { id: team.id } })).data
    ).toEqual({ chat: { counterpart: null } });
  });

  it('shows a chat with yourself as a direct chat with you in it', async () => {
    const { app, ada } = await world();

    const opened = await execute(
      app,
      'mutation ($id: ID!) { findOrCreateChat(participantId: $id) { kind title counterpart { name } participants { name } unreadCount } }',
      { as: ada, variables: { id: ada.id } }
    );

    expect(opened.errors).toBeUndefined();
    expect(opened.data).toEqual({
      findOrCreateChat: {
        kind: 'DIRECT',
        title: 'Ada',
        counterpart: { name: 'Ada' },
        participants: [{ name: 'Ada' }],
        unreadCount: 0,
      },
    });
  });

  it('counts what each viewer has yet to read, every chat in one batch', async () => {
    const { app, ada, grace, linus, team, direct } = await world();
    const services = app.services();
    const say = async (sender: User, chatId: string) => {
      const sent = await services.messages.send(sender, {
        chatId,
        content: 'hi',
      });
      if (!sent.ok) throw new Error('setup');
      return sent.value;
    };
    await say(linus, team.id);
    const latest = await say(linus, team.id);
    await say(grace, direct.id);
    const count = vi.spyOn(app.deps.repositories.reads, 'countUnread');
    const query = '{ chats { title unreadCount } }';

    expect((await execute(app, query, { as: ada })).data).toEqual({
      chats: [
        { title: 'Grace', unreadCount: 1 },
        { title: 'Team', unreadCount: 2 },
      ],
    });
    expect(count).toHaveBeenCalledTimes(1);
    // Grace has read nothing, but sending read the direct chat for her.
    expect((await execute(app, query, { as: grace })).data).toEqual({
      chats: [
        { title: 'Ada', unreadCount: 0 },
        { title: 'Team', unreadCount: 2 },
      ],
    });

    await services.messages.markRead(ada, latest.id);
    expect((await execute(app, query, { as: ada })).data).toEqual({
      chats: [
        { title: 'Grace', unreadCount: 1 },
        { title: 'Team', unreadCount: 0 },
      ],
    });
  });

  it("returns null for a chat the viewer isn't in", async () => {
    const { app, linus, direct } = await world();

    const result = await execute(
      app,
      'query ($id: ID!) { chat(id: $id) { id } }',
      {
        as: linus,
        variables: { id: direct.id },
      }
    );

    expect(result).toMatchObject({ data: { chat: null } });
    expect(result.errors).toBeUndefined();
  });

  it('resolves a whole chat list in one batch per relation', async () => {
    const { app, ada, grace, linus, team, direct } = await world();
    const extra = await app.fixtures.groupChat('Extra', [ada, linus]);
    const services = app.services();
    for (const [chat, sender] of [
      [team, linus],
      [direct, grace],
      [extra, ada],
    ] as const) {
      await services.messages.send(sender, {
        chatId: chat.id,
        content: `in ${chat.id}`,
      });
    }
    const { users, chats, messages } = app.deps.repositories;
    const spies = {
      users: vi.spyOn(users, 'findByIds'),
      chats: vi.spyOn(chats, 'findByIds'),
      pages: vi.spyOn(messages, 'findPages'),
    };

    const result = await execute(
      app,
      `{ chats {
          title
          participants { name }
          messages(limit: 1) { content createdAt sender { name } chat { id } }
      } }`,
      { as: ada }
    );

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      chats: [
        {
          title: 'Extra',
          participants: [{ name: 'Ada' }, { name: 'Linus' }],
          messages: [
            {
              content: `in ${extra.id}`,
              createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/),
              sender: { name: 'Ada' },
              chat: { id: extra.id },
            },
          ],
        },
        expect.objectContaining({ title: 'Grace' }),
        expect.objectContaining({ title: 'Team' }),
      ],
    });
    expect(spies.users).toHaveBeenCalledTimes(1); // the viewer came with their session
    expect(spies.pages).toHaveBeenCalledTimes(1);
    expect(spies.chats).toHaveBeenCalledTimes(1);
  });
});

describe('messages', () => {
  const send = `mutation ($chatId: ID!, $content: String!) {
    sendMessage(input: { chatId: $chatId, content: $content }) { content }
  }`;

  const sendPicture = `mutation ($chatId: ID!, $content: String, $picture: PictureInput) {
    sendMessage(input: { chatId: $chatId, content: $content, picture: $picture }) {
      content
      picture { width height bits }
    }
  }`;

  it('sends under an id the sender chose, and sending it again returns it, stored once', async () => {
    const { app, ada, team } = await world();
    const id = '3f0e1c2a-9b4d-4c8e-a1f2-0123456789ab';
    const sendAs = `mutation ($id: ID, $chatId: ID!, $content: String!) {
      sendMessage(input: { id: $id, chatId: $chatId, content: $content }) { id content }
    }`;
    const variables = { id, chatId: team.id, content: 'once' };

    const first = await execute(app, sendAs, { as: ada, variables });
    const again = await execute(app, sendAs, { as: ada, variables });
    const read = await execute(
      app,
      'query ($id: ID!) { messages(chatId: $id) { id content } }',
      { as: ada, variables: { id: team.id } }
    );
    const malformed = await execute(app, sendAs, {
      as: ada,
      variables: { ...variables, id: 'mine' },
    });

    expect(first.data).toEqual({ sendMessage: { id, content: 'once' } });
    expect(again.data).toEqual(first.data);
    expect(read.data).toEqual({ messages: [{ id, content: 'once' }] });
    expect(codeOf(malformed)).toBe('BAD_USER_INPUT');
    expect(malformed.errors?.[0]?.extensions['field']).toBe('id');
  });

  it('sends a picture, alone or with text, and reads it back', async () => {
    const { app, ada, team } = await world();
    const picture = pictureInput(13, 7);
    const kept = {
      width: 13,
      height: 7,
      bits: toBase64(examplePicture(13, 7).deflated),
    };

    const alone = await execute(app, sendPicture, {
      as: ada,
      variables: { chatId: team.id, picture },
    });
    const captioned = await execute(app, sendPicture, {
      as: ada,
      variables: { chatId: team.id, content: 'look', picture },
    });
    const read = await execute(
      app,
      'query ($id: ID!) { messages(chatId: $id) { content picture { width height bits } } }',
      { as: ada, variables: { id: team.id } }
    );

    expect(alone.data).toEqual({
      sendMessage: { content: null, picture: kept },
    });
    expect(captioned.data).toEqual({
      sendMessage: { content: 'look', picture: kept },
    });
    expect(read.data).toEqual({
      messages: [
        { content: null, picture: kept },
        { content: 'look', picture: kept },
      ],
    });
  });

  it('gives media an address of its own, and fetches bytes only when asked', async () => {
    const { app, ada, team } = await world();
    const findMedia = vi.spyOn(app.deps.repositories.messages, 'findMedia');
    for (const content of ['one', 'two']) {
      await execute(app, sendPicture, {
        as: ada,
        variables: { chatId: team.id, content, picture: pictureInput(13, 7) },
      });
    }
    findMedia.mockClear();

    const addresses = await execute(
      app,
      'query ($id: ID!) { messages(chatId: $id) { id picture { width url } } }',
      { as: ada, variables: { id: team.id } }
    );
    const sent = addresses.data?.['messages'] as { id: string }[];
    expect(addresses.data).toEqual({
      messages: sent.map(({ id }) => ({
        id,
        picture: { width: 13, url: `/media/${id}/picture` },
      })),
    });
    expect(findMedia).not.toHaveBeenCalled();

    // The deprecated bits still come, every message's in one batch.
    await execute(
      app,
      'query ($id: ID!) { messages(chatId: $id) { picture { bits } } }',
      { as: ada, variables: { id: team.id } }
    );
    expect(findMedia).toHaveBeenCalledTimes(1);
  });

  it('gives an avatar an address that changes with it', async () => {
    const { app, ada } = await world();
    const save = (avatar: unknown) =>
      execute(
        app,
        `mutation ($avatar: PictureInput) {
          updateProfile(input: { name: "Ada", avatar: $avatar }) { avatar { url } }
        }`,
        { as: ada, variables: { avatar } }
      );
    const urlOf = (result: Awaited<ReturnType<typeof save>>) =>
      (result.data?.['updateProfile'] as { avatar: { url: string } }).avatar
        .url;

    const first = urlOf(await save(pictureInput(64, 64)));
    const again = urlOf(await save(pictureInput(64, 64)));
    const changed = urlOf(await save(pictureInput(64, 64, 9)));

    expect(first).toMatch(new RegExp(`^/avatars/${ada.id}/[0-9a-z]+$`));
    expect(again).toBe(first);
    expect(changed).not.toBe(first);
  });

  it('pages a chat back from a message', async () => {
    const { app, ada, team } = await world();
    for (const content of ['one', 'two', 'three']) {
      await execute(app, send, {
        as: ada,
        variables: { chatId: team.id, content },
      });
    }
    const all = await execute(
      app,
      'query ($id: ID!) { chat(id: $id) { messages { id content } } }',
      { as: ada, variables: { id: team.id } }
    );
    const [, , third] = (all.data?.['chat'] as { messages: { id: string }[] })
      .messages;

    const earlier = await execute(
      app,
      'query ($id: ID!, $before: ID) { chat(id: $id) { messages(limit: 1, before: $before) { content } } }',
      { as: ada, variables: { id: team.id, before: third?.id } }
    );
    expect(earlier.data).toEqual({ chat: { messages: [{ content: 'two' }] } });
  });

  it("answers a chat's page from another chat's message, or from none, as Query.messages does", async () => {
    const { app, ada, team, direct } = await world();
    const elsewhere = await app.services().messages.send(ada, {
      chatId: direct.id,
      content: 'elsewhere',
    });
    if (!elsewhere.ok) throw new Error('not sent');
    const page = (cursor: string) =>
      Promise.all([
        execute(
          app,
          'query ($id: ID!, $after: ID) { chat(id: $id) { messages(after: $after) { id } } }',
          { as: ada, variables: { id: team.id, after: cursor } }
        ),
        execute(
          app,
          'query ($id: ID!, $after: ID) { messages(chatId: $id, after: $after) { id } }',
          { as: ada, variables: { id: team.id, after: cursor } }
        ),
      ]);

    // Not an empty page, which reads as no news: start again from the newest.
    for (const result of await page(elsewhere.value.id)) {
      expect(codeOf(result)).toBe('NOT_FOUND');
    }
    for (const result of await page('')) {
      expect(codeOf(result)).toBe('BAD_USER_INPUT');
      expect(result.errors?.[0]?.extensions['field']).toBe('after');
    }
  });

  it('rejects a bad picture, or a message with nothing in it, as bad input', async () => {
    const { app, ada, team } = await world();

    for (const [variables, field] of [
      [{ picture: { ...pictureInput(), width: 0 } }, 'picture'],
      [{ picture: pictureInput(8, 1, 5) }, 'picture'],
      [{}, 'content'],
    ] as const) {
      const result = await execute(app, sendPicture, {
        as: ada,
        variables: { chatId: team.id, ...variables },
      });
      expect(codeOf(result)).toBe('BAD_USER_INPUT');
      expect(result.errors?.[0]?.extensions['field']).toBe(field);
    }
  });

  const sendMovie = `mutation ($chatId: ID!, $content: String, $picture: PictureInput, $movie: MovieInput) {
    sendMessage(input: { chatId: $chatId, content: $content, picture: $picture, movie: $movie }) {
      content
      picture { width }
      movie { width height frames bits }
    }
  }`;

  it('sends a movie, alone or with text, and reads it back', async () => {
    const { app, ada, team } = await world();
    const movie = movieInput(13, 7, 5);
    const kept = {
      width: 13,
      height: 7,
      frames: 5,
      bits: toBase64(exampleMovie(13, 7, 5).coded),
    };

    const alone = await execute(app, sendMovie, {
      as: ada,
      variables: { chatId: team.id, movie },
    });
    const captioned = await execute(app, sendMovie, {
      as: ada,
      variables: { chatId: team.id, content: 'look', movie },
    });
    const read = await execute(
      app,
      'query ($id: ID!) { messages(chatId: $id) { content picture { width } movie { width height frames bits } } }',
      { as: ada, variables: { id: team.id } }
    );

    expect(alone.data).toEqual({
      sendMessage: { content: null, picture: null, movie: kept },
    });
    expect(captioned.data).toEqual({
      sendMessage: { content: 'look', picture: null, movie: kept },
    });
    expect(read.data).toEqual({
      messages: [
        { content: null, picture: null, movie: kept },
        { content: 'look', picture: null, movie: kept },
      ],
    });
  });

  it('rejects a bad movie, or a movie with a picture, as bad input', async () => {
    const { app, ada, team } = await world();

    for (const variables of [
      { movie: { ...movieInput(), frames: 0 } },
      { movie: movieInput(8, 1, 2, 8) },
      { picture: pictureInput(), movie: movieInput() },
    ]) {
      const result = await execute(app, sendMovie, {
        as: ada,
        variables: { chatId: team.id, ...variables },
      });
      expect(codeOf(result)).toBe('BAD_USER_INPUT');
      expect(result.errors?.[0]?.extensions['field']).toBe('movie');
    }
  });

  const sendSound = `mutation ($chatId: ID!, $content: String, $movie: MovieInput, $sound: SoundInput) {
    sendMessage(input: { chatId: $chatId, content: $content, movie: $movie, sound: $sound }) {
      content
      movie { frames }
      sound { frames bits }
    }
  }`;

  it('sends a sound, alone or with text, and reads it back', async () => {
    const { app, ada, team } = await world();
    const sound = soundInput(2);
    const kept = { frames: sound.frames, bits: sound.bits };

    const alone = await execute(app, sendSound, {
      as: ada,
      variables: { chatId: team.id, sound },
    });
    const captioned = await execute(app, sendSound, {
      as: ada,
      variables: { chatId: team.id, content: 'listen', sound },
    });
    const read = await execute(
      app,
      'query ($id: ID!) { messages(chatId: $id) { content movie { frames } sound { frames bits } } }',
      { as: ada, variables: { id: team.id } }
    );

    expect(alone.data).toEqual({
      sendMessage: { content: null, movie: null, sound: kept },
    });
    expect(captioned.data).toEqual({
      sendMessage: { content: 'listen', movie: null, sound: kept },
    });
    expect(read.data).toEqual({
      messages: [
        { content: null, movie: null, sound: kept },
        { content: 'listen', movie: null, sound: kept },
      ],
    });
  });

  it('rejects a bad sound, or a sound with a movie, as bad input', async () => {
    const { app, ada, team } = await world();

    for (const variables of [
      { sound: { ...soundInput(), frames: 1 } },
      { sound: soundInput(1, 0) },
      { movie: movieInput(), sound: soundInput() },
    ]) {
      const result = await execute(app, sendSound, {
        as: ada,
        variables: { chatId: team.id, ...variables },
      });
      expect(codeOf(result)).toBe('BAD_USER_INPUT');
      expect(result.errors?.[0]?.extensions['field']).toBe('sound');
    }
  });

  it('previews the first link in a message', async () => {
    const { app, ada, team } = await world({
      linkPreviewer: fakeLinkPreviewer([
        {
          url: 'https://example.com/page' as Url,
          site: 'Example',
          title: 'An example page',
          description: null,
          thumbnail: null,
        },
      ]),
    });
    const sent = await execute(
      app,
      `mutation ($chatId: ID!) {
        sendMessage(input: { chatId: $chatId, content: "see https://example.com/page" }) { id }
      }`,
      { as: ada, variables: { chatId: team.id } }
    );
    const id = (sent.data as { sendMessage: { id: string } }).sendMessage.id;

    const result = await execute(
      app,
      'query ($id: ID!) { linkPreview(messageId: $id) { url site title description thumbnail } }',
      { as: ada, variables: { id } }
    );

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      linkPreview: {
        url: 'https://example.com/page',
        site: 'Example',
        title: 'An example page',
        description: null,
        thumbnail: null,
      },
    });
  });

  it('rejects blank text as bad input', async () => {
    const { app, ada, team } = await world();

    const result = await execute(app, send, {
      as: ada,
      variables: { chatId: team.id, content: '   ' },
    });

    expect(codeOf(result)).toBe('BAD_USER_INPUT');
    expect(result.errors?.[0]?.extensions['field']).toBe('content');
  });

  it("hides someone else's chat as not found", async () => {
    const { app, linus, direct } = await world();

    const result = await execute(
      app,
      'query ($id: ID!) { messages(chatId: $id) { id } }',
      {
        as: linus,
        variables: { id: direct.id },
      }
    );

    expect(codeOf(result)).toBe('NOT_FOUND');
  });

  it('streams new messages to participants, titled from their side', async () => {
    const { app, ada, grace, linus, direct } = await world();
    const query = 'subscription { messageReceived { content chat { title } } }';
    const toGrace = nextEvent(await feed(app, grace, query));
    const toLinus = nextEvent(await feed(app, linus, query));

    await execute(app, send, {
      as: ada,
      variables: { chatId: direct.id, content: 'hello' },
    });

    expect(await toGrace).toEqual({
      data: { messageReceived: { content: 'hello', chat: { title: 'Ada' } } },
    });
    expect(await toLinus).toBe('nothing');
  });

  it("delivers a brand-new chat with everything the other person's chat list needs", async () => {
    const { app, ada, linus } = await world();
    const toLinus = nextEvent(
      await feed(
        app,
        linus,
        `subscription { messageReceived {
          content chat { id title participants { name } }
        } }`
      )
    );

    const opened = await execute(
      app,
      'mutation ($id: ID!) { findOrCreateChat(participantId: $id) { id } }',
      { as: ada, variables: { id: linus.id } }
    );
    const chatId = (opened.data?.['findOrCreateChat'] as { id: string }).id;
    await execute(app, send, {
      as: ada,
      variables: { chatId, content: 'hi!' },
    });

    expect(await toLinus).toEqual({
      data: {
        messageReceived: {
          content: 'hi!',
          chat: {
            id: chatId,
            title: 'Ada',
            participants: [{ name: 'Ada' }, { name: 'Linus' }],
          },
        },
      },
    });
  });

  it('refuses an anonymous subscription', async () => {
    const { app } = await world();

    const result = await subscribe({
      schema,
      document: parse('subscription { messageReceived { id } }'),
      contextValue: await contextFor(app),
    });

    expect(codeOf(result as ExecutionResult)).toBe('UNAUTHENTICATED');
  });
});

describe('push', () => {
  const browser = { ...fakeBrowser('ada-phone') };
  const ENABLE = `mutation ($subscription: PushSubscriptionInput!) {
    enablePush(subscription: $subscription)
  }`;
  const DISABLE = `mutation ($endpoint: String!) {
    disablePush(endpoint: $endpoint)
  }`;

  it('hands out the key browsers subscribe with, signed in or not', async () => {
    const { app } = await world();
    expect((await execute(app, '{ pushKey }')).data).toEqual({
      pushKey: TEST_PUSH_KEY,
    });
  });

  it("remembers and forgets the viewer's browser", async () => {
    const { app, ada } = await world();
    const browsers = () =>
      app.deps.repositories.pushSubscriptions.findByUserIds([ada.id]);

    const enabled = await execute(app, ENABLE, {
      as: ada,
      variables: { subscription: browser },
    });
    expect(enabled.data).toEqual({ enablePush: true });
    expect(await browsers()).toEqual([
      { userId: ada.id, subscription: browser },
    ]);

    const disabled = await execute(app, DISABLE, {
      as: ada,
      variables: { endpoint: browser.endpoint },
    });
    expect(disabled.data).toEqual({ disablePush: true });
    expect(await browsers()).toEqual([]);
  });

  it('refuses anonymous callers and addresses that are not push services', async () => {
    const { app, ada } = await world();

    expect(
      codeOf(
        await execute(app, ENABLE, { variables: { subscription: browser } })
      )
    ).toBe('UNAUTHENTICATED');
    expect(
      codeOf(
        await execute(app, ENABLE, {
          as: ada,
          variables: {
            subscription: { ...browser, endpoint: 'https://127.0.0.1/' },
          },
        })
      )
    ).toBe('BAD_USER_INPUT');
  });

  it('counts the viewer as watching a chat while the subscription is open', async () => {
    const { app, ada, team } = await world();
    const stream = await feed(
      app,
      ada,
      `subscription { watching(chatId: "${team.id}") }`
    );

    const reading = stream.next();
    await vi.waitFor(() =>
      expect(app.deps.watching.isWatching(ada.id, team.id)).toBe(true)
    );

    await stream.return?.();
    await reading;
    expect(app.deps.watching.isWatching(ada.id, team.id)).toBe(false);
  });
});

describe('reads', () => {
  const READ = 'mutation ($id: ID!) { markRead(messageId: $id) }';
  const INFO = `query ($id: ID!) {
    message(id: $id) { content sender { name } readBy { reader { name } at } }
  }`;

  it('says who has read a message, and when they first did', async () => {
    const { app, ada, grace, linus, team } = await world();
    const services = app.services();
    const first = await services.messages.send(ada, {
      chatId: team.id,
      content: 'one',
    });
    const second = await services.messages.send(ada, {
      chatId: team.id,
      content: 'two',
    });
    if (!first.ok || !second.ok) throw new Error('setup');

    await execute(app, READ, { as: grace, variables: { id: first.value.id } });
    await execute(app, READ, { as: linus, variables: { id: second.value.id } });
    await execute(app, READ, { as: ada, variables: { id: second.value.id } });
    const info = await execute(app, INFO, {
      as: ada,
      variables: { id: first.value.id },
    });

    expect(info.data).toEqual({
      message: {
        content: 'one',
        sender: { name: 'Ada' },
        readBy: [
          { reader: { name: 'Grace' }, at: expect.any(String) },
          { reader: { name: 'Linus' }, at: expect.any(String) },
        ],
      },
    });
  });

  it("knows no message outside the viewer's chats", async () => {
    const { app, ada, grace, direct } = await world();
    const sent = await app
      .services()
      .messages.send(ada, { chatId: direct.id, content: 'psst' });
    if (!sent.ok) throw new Error('setup');
    const linus = await app.fixtures.user({ name: 'Linus Two' });

    const info = await execute(app, INFO, {
      as: linus,
      variables: { id: sent.value.id },
    });
    const read = await execute(app, READ, {
      as: linus,
      variables: { id: sent.value.id },
    });

    expect(info.data).toEqual({ message: null });
    expect(codeOf(read)).toBe('NOT_FOUND');
    expect(
      (
        await execute(app, INFO, {
          as: grace,
          variables: { id: sent.value.id },
        })
      ).data
    ).toEqual({
      message: { content: 'psst', sender: { name: 'Ada' }, readBy: [] },
    });
  });

  it('reads a whole history in one batch', async () => {
    const { app, ada, grace, team } = await world();
    const services = app.services();
    for (const content of ['one', 'two', 'three']) {
      await services.messages.send(ada, { chatId: team.id, content });
    }
    const findReads = vi.spyOn(app.deps.repositories.reads, 'findByMessageIds');

    const result = await execute(
      app,
      `query ($chatId: ID!) {
        messages(chatId: $chatId) { readBy { reader { name } } }
      }`,
      { as: grace, variables: { chatId: team.id } }
    );

    expect(result.errors).toBeUndefined();
    expect(findReads).toHaveBeenCalledTimes(1);
  });
});

describe('typing', () => {
  it("tells the chat's other participants who is writing", async () => {
    const { app, ada, grace, linus, direct } = await world();
    const query = 'subscription { typing { chatId user { name } } }';
    const toGrace = nextEvent(await feed(app, grace, query));
    const toLinus = nextEvent(await feed(app, linus, query));

    const said = await execute(
      app,
      'mutation ($chatId: ID!) { typing(chatId: $chatId) }',
      { as: ada, variables: { chatId: direct.id } }
    );

    expect(said.data).toEqual({ typing: true });
    expect(await toGrace).toEqual({
      data: { typing: { chatId: direct.id, user: { name: 'Ada' } } },
    });
    expect(await toLinus).toBe('nothing');
  });
});

describe('admin', () => {
  const storage = `{ admin { storage {
    usedBytes limitBytes freeBytes
    contents { kind count bytes }
    tables { name bytes }
  } } }`;

  it("shows the server's admins how full the database is", async () => {
    const { app, ada } = await world({
      admins: ['ada@example.com' as Email],
      storageGauge: fakeStorageGauge({
        databaseBytes: 3_000_000_000,
        tables: [{ name: 'Message', bytes: 2_900_000_000 }],
        contents: [{ kind: 'movie', count: 7, bytes: 2_500_000_000 }],
      }),
      storageLimit: 4_000_000_000,
    });

    expect((await execute(app, storage, { as: ada })).data).toEqual({
      admin: {
        storage: {
          usedBytes: 3_000_000_000,
          limitBytes: 4_000_000_000,
          freeBytes: 1_000_000_000,
          contents: [{ kind: 'MOVIE', count: 7, bytes: 2_500_000_000 }],
          tables: [{ name: 'Message', bytes: 2_900_000_000 }],
        },
      },
    });
  });

  it('is nothing to anyone else, signed in or not', async () => {
    const measure = vi.fn();
    const { app, grace } = await world({
      admins: ['ada@example.com' as Email],
      storageGauge: { measure },
    });

    expect((await execute(app, storage, { as: grace })).data).toEqual({
      admin: null,
    });
    expect((await execute(app, storage)).data).toEqual({ admin: null });
    expect(measure).not.toHaveBeenCalled();
  });
});

describe('GIFs', () => {
  const at = (path: string) =>
    GiphyMedia.parse(
      `https://media.giphy.com/media/${path}?cid=c&ct=g`
    ) as GiphyMedia;
  const wave: Gif = {
    id: 'wave1',
    title: 'Wave',
    still: at('wave1/100_s.gif'),
    movie: at('wave1/200.mp4'),
  };
  const GIFS = `query ($search: String, $after: String) {
    gifs(search: $search, after: $after) { gifs { id title still movie } next }
  }`;

  it('says whether they’re on, to anyone', async () => {
    const { app } = await world();
    expect((await execute(app, '{ gifsOn }')).data).toEqual({ gifsOn: true });
    const off = await world({ giphy: null });
    expect((await execute(off.app, '{ gifsOn }')).data).toEqual({
      gifsOn: false,
    });
  });

  it('finds them for the signed-in, each still and movie at this server’s address', async () => {
    const { app, ada } = await world({ giphy: fakeGiphy([wave]) });

    const result = await execute(app, GIFS, {
      as: ada,
      variables: { search: 'wave' },
    });

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      gifs: {
        gifs: [
          {
            id: 'wave1',
            title: 'Wave',
            still: `/giphy/media?url=${encodeURIComponent(wave.still)}`,
            movie: `/giphy/media?url=${encodeURIComponent(wave.movie)}`,
          },
        ],
        next: null,
      },
    });
    expect(codeOf(await execute(app, GIFS))).toBe('UNAUTHENTICATED');
  });

  it('pages on by the cursor it gave', async () => {
    const many = Array.from({ length: 25 }, (_, i) => ({
      ...wave,
      id: `g${i}`,
    }));
    const { app, ada } = await world({ giphy: fakeGiphy(many) });

    const first = await execute(app, GIFS, { as: ada });
    const { next } = (first.data as { gifs: { next: string } }).gifs;
    expect(next).toBe('24');
    const second = await execute(app, GIFS, {
      as: ada,
      variables: { after: next },
    });
    expect(second.data).toMatchObject({
      gifs: { gifs: [{ id: 'g24' }], next: null },
    });
    expect(
      codeOf(await execute(app, GIFS, { as: ada, variables: { after: 'x' } }))
    ).toBe('BAD_USER_INPUT');
  });

  it('is null while they’re off, and says when GIPHY can’t answer', async () => {
    const off = await world({ giphy: null });
    expect((await execute(off.app, GIFS, { as: off.ada })).data).toEqual({
      gifs: null,
    });

    const giphy = fakeGiphy();
    const { app, ada } = await world({ giphy });
    for (const busy of [true, false]) {
      vi.spyOn(giphy, 'search').mockResolvedValueOnce({
        ok: false,
        error: { type: 'Unavailable', service: 'GIPHY', busy },
      });
      const result = await execute(app, GIFS, { as: ada });
      expect(codeOf(result)).toBe('SERVICE_UNAVAILABLE');
      expect(result.errors?.[0]?.message).toMatch(
        busy ? /^GIPHY has had all the searches/ : /^GIPHY can’t be reached/
      );
    }
  });
});
