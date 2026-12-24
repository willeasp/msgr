import {
  invalidCredentials,
  invalidInput,
  notFound,
  tooManyAttempts,
  type InvalidCredentials,
  type InvalidInput,
  type NotFound,
  type TooManyAttempts,
} from '../domain/errors.js';
import { directPair, type DirectChat } from '../domain/chat.js';
import {
  codeMail,
  CodeRequestId,
  EmailCode,
  newCodeRequest,
  wrongCode,
} from '../domain/email-code.js';
import { InviteCode, letsIn, type Invite } from '../domain/invite.js';
import { err, ok, type Result } from '../domain/result.js';
import {
  DisplayName,
  Email,
  type Account,
  type Session,
  type User,
} from '../domain/user.js';
import type { Loaders } from './loaders.js';
import { createNotifier } from './notifier.js';
import type { Dependencies } from './ports.js';

export type AuthService = ReturnType<typeof createAuthService>;

/** What someone new joins with, besides the email a code proves. */
export interface Joining {
  readonly inviteCode: string;
  readonly name: string;
}

/** The code from an email, and the request it answers. */
export interface CodeAnswer {
  readonly requestId: string;
  readonly code: string;
}

/** A new account's session, and its direct chat with whoever invited it. */
export interface Welcome extends Session {
  /** `null` for an account nobody invited (the first, from the command line) or that had joined already. */
  readonly chat: DirectChat | null;
}

export function createAuthService(deps: Dependencies, loaders: Loaders) {
  const {
    repositories,
    passwords,
    tokens,
    emailCodes,
    mailer,
    throttle,
    mailThrottle,
    clock,
    chatEvents,
  } = deps;
  const notifier = createNotifier(deps);

  const sessionFor = async (account: Account): Promise<Session> => ({
    user: account.user,
    token: await tokens.issue(account),
  });

  /** Signs a new account in, and starts its chat with whoever invited it. */
  async function welcome(
    account: Account & Pick<Invite, 'invitedBy'>
  ): Promise<Welcome> {
    const { user, invitedBy } = account;
    // They know each other: start their chat, and tell whoever sent the invite.
    let chat: DirectChat | null = null;
    if (invitedBy) {
      const pair = directPair(invitedBy, user.id);
      if (!pair.ok) throw new Error(`${user.id} cannot have invited itself`);
      chat = await repositories.chats.saveDirect(pair.value);
      const event = { chat, by: user.id, reason: 'invite-accepted' } as const;
      await chatEvents.publish(event, invitedBy);
      // Not awaited: joining needn't wait for push services.
      void notifier.chatAdded(event, user, invitedBy);
    }
    return { ...(await sessionFor(account)), chat };
  }

  /** What someone joins with, if their invite is still good. */
  async function checked(raw: Joining): Promise<
    Result<
      {
        inviteCode: InviteCode;
        name: DisplayName;
        invite: Pick<Invite, 'email'>;
      },
      InvalidInput | NotFound
    >
  > {
    const inviteCode = InviteCode.parse(raw.inviteCode);
    if (!inviteCode.ok) return inviteCode;
    const name = DisplayName.parse(raw.name);
    if (!name.ok) return name;
    const invite = await repositories.invites.findRedeemable(
      inviteCode.value,
      clock()
    );
    return invite
      ? ok({ inviteCode: inviteCode.value, name: name.value, invite })
      : err(notFound('Invite'));
  }

  /** Spends a code: the email it proves is whoever typed it's. */
  async function prove(
    answer: CodeAnswer
  ): Promise<Result<Email, InvalidInput>> {
    const code = EmailCode.parse(answer.code);
    if (!code.ok) return code;
    const id = CodeRequestId.parse(answer.requestId);
    if (!id.ok) return id;
    const email = await repositories.emailCodes.redeem(
      id.value,
      code.value,
      clock()
    );
    return email ? ok(email) : err(wrongCode());
  }

  return {
    /**
     * Emails a code to whoever has an account with this email or, with an
     * invite, to anyone. The request's id, to give back with the code: the
     * same whether or not anything was sent, so it never tells who's here.
     */
    async sendCode(input: {
      readonly email: string;
      readonly joining?: Joining | null;
    }): Promise<
      Result<CodeRequestId, InvalidInput | NotFound | TooManyAttempts>
    > {
      const email = Email.parse(input.email);
      if (!email.ok) return email;
      if (input.joining) {
        const newcomer = await checked(input.joining);
        if (!newcomer.ok) return newcomer;
        if (!letsIn(newcomer.value.invite, email.value)) {
          return err(invalidInput('email', 'This invite is for another email'));
        }
        // An invite can write to anyone, so it can only write so much.
        if (!mailThrottle.attempt(`invite:${newcomer.value.inviteCode}`)) {
          return err(tooManyAttempts());
        }
      }
      if (!mailThrottle.attempt(`email:${email.value}`)) {
        return err(tooManyAttempts());
      }

      const wanted =
        Boolean(input.joining) ||
        (await repositories.users.findCredentials(email.value)) !== null;
      const now = clock();
      const request = newCodeRequest(emailCodes(), email.value, now);
      // Kept even for nobody, or trying a code would be quicker for them.
      await repositories.emailCodes.save(request, now);
      if (wanted) {
        // After the answer: taking longer would tell there's someone to write to.
        setImmediate(() =>
          mailer.send(request.email, codeMail(request.code)).then(
            // Their mistake rather than ours, but no page can tell them.
            (outcome) => {
              if (outcome === 'refused') {
                console.warn('No mail can go to an address');
              }
            },
            (error) => console.error('Emailing a code failed', error)
          )
        );
      }
      return ok(request.id);
    },

    /** Signs in whoever a code proves the email of. */
    async signIn(answer: CodeAnswer): Promise<Result<Session, InvalidInput>> {
      const email = await prove(answer);
      if (!email.ok) return email;
      const account = await repositories.users.findCredentials(email.value);
      // Asked for by nobody who has joined, with an invite or without.
      return account ? ok(await sessionFor(account)) : err(wrongCode());
    },

    /**
     * Spends an invite on a new account for the email a code proves, and signs
     * it in. Whoever has joined with that email is signed in to the account
     * they have, and the invite is left for someone new.
     */
    async join(
      input: CodeAnswer & Joining
    ): Promise<Result<Welcome, InvalidInput | NotFound>> {
      // Before the code is spent: it proves the email only once.
      const newcomer = await checked(input);
      if (!newcomer.ok) return newcomer;
      const { inviteCode, name } = newcomer.value;
      const email = await prove(input);
      if (!email.ok) return email;

      const joined = await repositories.invites.redeem(
        inviteCode,
        { email: email.value, name },
        clock()
      );
      if (joined.ok) return ok(await welcome(joined.value));
      const account =
        joined.error === 'EmailTaken' &&
        (await repositories.users.findCredentials(email.value));
      return account
        ? ok({ ...(await sessionFor(account)), chat: null })
        : err(notFound('Invite'));
    },

    /** Every failure looks the same, so the response never reveals which emails exist. */
    async login(input: {
      readonly email: string;
      readonly password: string;
    }): Promise<Result<Session, InvalidCredentials | TooManyAttempts>> {
      const email = Email.parse(input.email);
      if (!email.ok) return err(invalidCredentials());
      if (!throttle.attempt(`login:${email.value}`)) {
        return err(tooManyAttempts());
      }

      const credentials = await repositories.users.findCredentials(email.value);
      const verified = await passwords.verify(
        input.password,
        credentials?.passwordHash ?? null
      );
      if (!credentials || !verified) return err(invalidCredentials());

      return ok(await sessionFor(credentials));
    },

    /**
     * How people joined before, taking their word for their email: refused, or
     * someone invited could make an account for another's, and wait for them.
     * An app kept from then says how to go on.
     */
    signUp: (): Result<never, InvalidInput> =>
      err(
        invalidInput(
          'email',
          'Joining Msgr has changed. Reload this page and try again.'
        )
      ),

    /** The user behind a session token, or `null` for an anonymous viewer. */
    async authenticate(token: string | undefined): Promise<User | null> {
      if (!token) return null;
      const claim = await tokens.verify(token);
      const user = claim && (await repositories.users.findBySession(claim));
      // The operation is about to ask for them by id.
      if (user) loaders.user.prime(user.id, user);
      return user;
    },
  };
}
