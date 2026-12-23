import type { PasswordResetRepository } from '../../application/ports.js';
import type { PrismaClient } from './client.js';
import { codeHash } from './code-hash.js';
import { toUser, userFields } from './user.repository.js';

export function prismaPasswordResetRepository(
  db: PrismaClient
): PasswordResetRepository {
  return {
    async save({ code, userId, expiresAt }) {
      const reset = { codeHash: codeHash(code), expiresAt };
      await db.passwordReset.upsert({
        where: { userId },
        create: { userId, ...reset },
        update: reset,
      });
    },

    async findUser(code, at) {
      const row = await db.passwordReset.findUnique({
        where: { codeHash: codeHash(code), expiresAt: { gt: at } },
        select: { user: { select: userFields } },
      });
      return row && toUser(row.user);
    },

    redeem: (code, passwordHash, at) =>
      db.$transaction(async (tx) => {
        const live = { codeHash: codeHash(code), expiresAt: { gt: at } };
        const reset = await tx.passwordReset.findUnique({ where: live });
        // Only one of two at once deletes it, which is what makes it single-use.
        const claimed = await tx.passwordReset.deleteMany({ where: live });
        if (!reset || claimed.count === 0) return null;
        const { userId } = reset;
        await tx.pushSubscription.deleteMany({ where: { userId } });
        const { sessionVersion, ...user } = await tx.user.update({
          where: { id: userId },
          data: { password: passwordHash, sessionVersion: { increment: 1 } },
          select: { ...userFields, sessionVersion: true },
        });
        return { user: toUser(user), sessionVersion };
      }),
  };
}
