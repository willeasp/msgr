import type { EmailCodeRepository } from '../../application/ports.js';
import {
  CODE_TRIES,
  triesCountSince,
  withinTries,
  type CodeRequest,
} from '../../domain/email-code.js';
import type { Email } from '../../domain/user.js';
import { Prisma, type PrismaClient } from './client.js';
import { codeHash as hashOf } from './code-hash.js';

/**
 * Six digits alone are quickly found from their hash. Hashed with the
 * request's id, of which the row keeps only a hash too, they aren't.
 */
const keyOf = ({ id, code }: Pick<CodeRequest, 'id' | 'code'>) => ({
  idHash: hashOf(id),
  codeHash: hashOf(`${id}:${code}`),
});

/**
 * How many expired requests are kept while their tries count, so that made-up
 * emails can't fill the database. Past it the oldest go early, but never those
 * of an account: a flood would give whoever guesses at it a fresh start.
 */
const MAX_KEPT = 50_000;

/** A moment as Prisma keeps it, in a column with no time zone. */
const utc = (at: Date) =>
  Prisma.sql`${at.toISOString()}::timestamptz AT TIME ZONE 'UTC'`;

export function prismaEmailCodeRepository(
  db: PrismaClient,
  maxKept = MAX_KEPT
): EmailCodeRepository {
  return {
    async save({ email, expiresAt, ...secrets }, at) {
      await db.$executeRaw`
        DELETE FROM "EmailCode"
        WHERE "expiresAt" <= ${utc(triesCountSince(at))}
          OR "expiresAt" <= (
            SELECT "expiresAt" FROM "EmailCode"
            WHERE "expiresAt" <= ${utc(at)}
            ORDER BY "expiresAt" DESC
            OFFSET ${maxKept} LIMIT 1
          ) AND "email" NOT IN (SELECT "email" FROM "User")`;
      const key = keyOf(secrets);
      await db.emailCode.create({
        data: { ...key, email, expiresAt, triesLeft: CODE_TRIES },
      });
      // Counted once it's there, so of many saved at once each sees those before.
      const requests = await db.emailCode.findMany({
        where: { email },
        select: { triesLeft: true, expiresAt: true },
      });
      if (withinTries(requests, at)) return true;
      await db.emailCode.deleteMany({ where: { idHash: key.idHash } });
      return false;
    },

    async redeem(id, code, at) {
      const { idHash, codeHash } = keyOf({ id, code });
      // Counted before it's compared, so guesses sent all at once count too.
      const [tried] = await db.emailCode.updateManyAndReturn({
        where: { idHash, triesLeft: { gt: 0 }, expiresAt: { gt: at } },
        data: { triesLeft: { decrement: 1 } },
      });
      if (tried?.codeHash !== codeHash) return null;
      // Only one of two at once deletes it, which is what makes it single-use.
      const claimed = await db.emailCode.deleteMany({ where: { idHash } });
      return claimed.count === 1 ? (tried.email as Email) : null;
    },
  };
}
