import type { EmailCodeRepository } from '../../application/ports.js';
import { CODE_TRIES, type CodeRequest } from '../../domain/email-code.js';
import type { Email } from '../../domain/user.js';
import type { PrismaClient } from './client.js';
import { codeHash as hashOf } from './code-hash.js';

/**
 * Eight digits alone are quickly found from their hash. Hashed with the
 * request's id, of which the row keeps only a hash too, they aren't.
 */
const keyOf = ({ id, code }: Pick<CodeRequest, 'id' | 'code'>) => ({
  idHash: hashOf(id),
  codeHash: hashOf(`${id}:${code}`),
});

export function prismaEmailCodeRepository(
  db: PrismaClient
): EmailCodeRepository {
  return {
    async save({ email, expiresAt, ...secrets }, at) {
      await db.emailCode.deleteMany({ where: { expiresAt: { lte: at } } });
      await db.emailCode.create({
        data: {
          ...keyOf(secrets),
          email,
          expiresAt,
          triesLeft: CODE_TRIES,
        },
      });
    },

    async redeem(id, code, at) {
      const { idHash, codeHash } = keyOf({ id, code });
      // Counted before it's compared, so guesses sent all at once count too.
      const tried = await db.emailCode.updateMany({
        where: { idHash, triesLeft: { gt: 0 }, expiresAt: { gt: at } },
        data: { triesLeft: { decrement: 1 } },
      });
      if (tried.count === 0) return null;
      const right = await db.emailCode.findUnique({
        where: { idHash, codeHash },
      });
      // Only one of two at once deletes it, which is what makes it single-use.
      const claimed = await db.emailCode.deleteMany({
        where: { idHash, codeHash },
      });
      return right && claimed.count === 1 ? (right.email as Email) : null;
    },
  };
}
