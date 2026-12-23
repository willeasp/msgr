import { Admin } from '../domain/admin.js';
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
import { InviteCode, type Invite } from '../domain/invite.js';
import { err, ok, type Result } from '../domain/result.js';
import {
  DisplayName,
  Email,
  NewPassword,
  type Account,
  type Session,
  type User,
} from '../domain/user.js';
import type { Loaders } from './loaders.js';
import { createNotifier } from './notifier.js';
import type { Dependencies } from './ports.js';

export type AuthService = ReturnType<typeof createAuthService>;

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
    codeThrottle,
    clock,
    chatEvents,
    admins,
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
      // Not awaited: signing up needn't wait for push services.
      void notifier.chatAdded(event, user, invitedBy);
    }
    return { ...(await sessionFor(account)), chat };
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
      readonly inviteCode?: string | null;
    }): Promise<
      Result<CodeRequestId, InvalidInput | NotFound | TooManyAttempts>
    > {
      const email = Email.parse(input.email);
      if (!email.ok) return email;
      const now = clock();
      if (input.inviteCode) {
        const code = InviteCode.parse(input.inviteCode);
        if (!code.ok) return code;
        if (!(await repositories.invites.findRedeemable(code.value, now))) {
          return err(notFound('Invite'));
        }
        // An invite can write to anyone, so it can only write so much.
        if (!codeThrottle.attempt(`invite:${code.value}`)) {
          return err(tooManyAttempts());
        }
      }
      if (!codeThrottle.attempt(`email:${email.value}`)) {
        return err(tooManyAttempts());
      }

      const wanted =
        Boolean(input.inviteCode) ||
        (await repositories.users.findCredentials(email.value)) !== null;
      const request = newCodeRequest(emailCodes(), email.value, now);
      if (wanted) {
        // Not awaited: taking longer would tell that there's someone to write to.
        void repositories.emailCodes
          .save(request, now)
          .then(() => mailer.send(request.email, codeMail(request.code)))
          .catch((error) => console.error('Emailing a code failed', error));
      }
      return ok(request.id);
    },

    /** Signs in whoever a code proves the email of. */
    async signIn(answer: CodeAnswer): Promise<Result<Session, InvalidInput>> {
      const email = await prove(answer);
      if (!email.ok) return email;
      const account = await repositories.users.findCredentials(email.value);
      // Asked for with an invite, by someone who hasn't joined with it.
      return account ? ok(await sessionFor(account)) : err(wrongCode());
    },

    /**
     * Spends an invite on a new account for the email a code proves, and signs
     * it in. Whoever has joined with that email is signed in to the account
     * they have, and the invite is left for someone new.
     */
    async join(
      input: CodeAnswer & {
        readonly inviteCode: string;
        readonly name: string;
      }
    ): Promise<Result<Welcome, InvalidInput | NotFound>> {
      const code = InviteCode.parse(input.inviteCode);
      if (!code.ok) return code;
      const name = DisplayName.parse(input.name);
      if (!name.ok) return name;
      // Checked before the code is spent: it proves the email only once.
      if (!(await repositories.invites.findRedeemable(code.value, clock()))) {
        return err(notFound('Invite'));
      }
      const email = await prove(input);
      if (!email.ok) return email;

      const joined = await repositories.invites.redeem(
        code.value,
        { email: email.value, name: name.value, passwordHash: null },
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

    /** Spends an invite on a new account with a password, for an email nobody has proved is theirs. */
    async signUp(input: {
      readonly inviteCode: string;
      readonly name: string;
      readonly email: string;
      readonly password: string;
    }): Promise<Result<Welcome, InvalidInput | NotFound>> {
      const code = InviteCode.parse(input.inviteCode);
      if (!code.ok) return code;
      const name = DisplayName.parse(input.name);
      if (!name.ok) return name;
      const email = Email.parse(input.email);
      if (!email.ok) return email;
      const password = NewPassword.parse(input.password);
      if (!password.ok) return password;

      // Checked before hashing, so made-up codes cost nothing.
      const now = clock();
      const invite = await repositories.invites.findRedeemable(code.value, now);
      if (!invite) return err(notFound('Invite'));

      const passwordHash = await passwords.hash(password.value);
      // An admin's email answers as a taken one does, rather than say what it is.
      const redeemed = Admin.mayJoin(email.value, invite, admins)
        ? await repositories.invites.redeem(
            code.value,
            { email: email.value, name: name.value, passwordHash },
            now
          )
        : err('EmailTaken' as const);
      if (!redeemed.ok) {
        return err(
          redeemed.error === 'EmailTaken'
            ? invalidInput('email', 'Someone already signed up with this email')
            : notFound('Invite')
        );
      }

      return ok(await welcome(redeemed.value));
    },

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
