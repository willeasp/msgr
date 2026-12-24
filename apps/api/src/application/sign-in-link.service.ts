import type { Admin } from '../domain/admin.js';
import { notFound, type NotFound } from '../domain/errors.js';
import { err, ok, type Result } from '../domain/result.js';
import {
  newSignInLink,
  SignInLinkCode,
  type SignInLink,
} from '../domain/sign-in-link.js';
import { UserId, type Session, type User } from '../domain/user.js';
import type { Loaders } from './loaders.js';
import type { Dependencies } from './ports.js';

export type SignInLinkService = ReturnType<typeof createSignInLinkService>;

export function createSignInLinkService(
  { repositories, tokens, signInLinkCodes, clock, liveSessions }: Dependencies,
  loaders: Loaders
) {
  return {
    /** A way back in for someone else, in place of any they had. Only an admin may make one. */
    async create(
      _admin: Admin,
      userId: string
    ): Promise<Result<SignInLink, NotFound>> {
      const user = await loaders.user.load(UserId(userId));
      if (!user) return err(notFound('User'));
      const link = newSignInLink(signInLinkCodes(), user.id, clock());
      await repositories.signInLinks.save(link);
      return ok(link);
    },

    /** Whoever a code can still let in. Null for used, replaced, expired and made-up alike. */
    async userOf(raw: string): Promise<User | null> {
      const code = SignInLinkCode.parse(raw);
      if (!code.ok) return null;
      return repositories.signInLinks.findUser(code.value, clock());
    },

    /** Spends the code, and signs its user in: here, and nowhere else any more. */
    async redeem(raw: string): Promise<Result<Session, NotFound>> {
      const code = SignInLinkCode.parse(raw);
      if (!code.ok) return code;
      const account = await repositories.signInLinks.redeem(
        code.value,
        clock()
      );
      if (!account) return err(notFound('SignInLink'));
      liveSessions.end(account.user.id);
      return ok({ user: account.user, token: await tokens.issue(account) });
    },
  };
}
