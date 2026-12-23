import type { Admin } from '../domain/admin.js';
import {
  notFound,
  type InvalidInput,
  type NotFound,
} from '../domain/errors.js';
import {
  newPasswordReset,
  ResetCode,
  type PasswordReset,
} from '../domain/password-reset.js';
import { err, ok, type Result } from '../domain/result.js';
import {
  NewPassword,
  UserId,
  type Session,
  type User,
} from '../domain/user.js';
import type { Loaders } from './loaders.js';
import type { Dependencies } from './ports.js';

export type PasswordResetService = ReturnType<
  typeof createPasswordResetService
>;

export function createPasswordResetService(
  {
    repositories,
    passwords,
    tokens,
    resetCodes,
    clock,
    liveSessions,
  }: Dependencies,
  loaders: Loaders
) {
  return {
    /** A way back in for someone else, in place of any they had. Only an admin may make one. */
    async create(
      _admin: Admin,
      userId: string
    ): Promise<Result<PasswordReset, NotFound>> {
      const user = await loaders.user.load(UserId(userId));
      if (!user) return err(notFound('User'));
      const reset = newPasswordReset(resetCodes(), user.id, clock());
      await repositories.passwordResets.save(reset);
      return ok(reset);
    },

    /** Whoever a code can still let in. Null for used, replaced, expired and made-up alike. */
    async userOf(raw: string): Promise<User | null> {
      const code = ResetCode.parse(raw);
      if (!code.ok) return null;
      return repositories.passwordResets.findUser(code.value, clock());
    },

    /** Spends the code on a new password, and signs its user in: here, and nowhere else any more. */
    async redeem(input: {
      readonly code: string;
      readonly password: string;
    }): Promise<Result<Session, InvalidInput | NotFound>> {
      const code = ResetCode.parse(input.code);
      if (!code.ok) return code;
      const password = NewPassword.parse(input.password);
      if (!password.ok) return password;

      // Checked before hashing, so made-up codes cost nothing.
      const now = clock();
      if (!(await repositories.passwordResets.findUser(code.value, now))) {
        return err(notFound('PasswordReset'));
      }

      const account = await repositories.passwordResets.redeem(
        code.value,
        await passwords.hash(password.value),
        now
      );
      if (!account) return err(notFound('PasswordReset'));
      liveSessions.end(account.user.id);
      return ok({ user: account.user, token: await tokens.issue(account) });
    },
  };
}
