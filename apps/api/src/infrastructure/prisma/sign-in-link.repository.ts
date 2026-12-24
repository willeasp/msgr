import type { SignInLinkRepository } from '../../application/ports.js';
import type { PrismaClient } from './client.js';
import { codeHash } from './code-hash.js';
import { toUser, userFields } from './user.repository.js';

export function prismaSignInLinkRepository(
  db: PrismaClient
): SignInLinkRepository {
  return {
    async save({ code, userId, expiresAt }) {
      const link = { codeHash: codeHash(code), expiresAt };
      await db.signInLink.upsert({
        where: { userId },
        create: { userId, ...link },
        update: link,
      });
    },

    async findUser(code, at) {
      const row = await db.signInLink.findUnique({
        where: { codeHash: codeHash(code), expiresAt: { gt: at } },
        select: { user: { select: userFields } },
      });
      return row && toUser(row.user);
    },

    redeem: (code, at) =>
      db.$transaction(async (tx) => {
        const live = { codeHash: codeHash(code), expiresAt: { gt: at } };
        const link = await tx.signInLink.findUnique({ where: live });
        // Only one of two at once deletes it, which is what makes it single-use.
        const claimed = await tx.signInLink.deleteMany({ where: live });
        if (!link || claimed.count === 0) return null;
        const { userId } = link;
        await tx.pushSubscription.deleteMany({ where: { userId } });
        const { sessionVersion, ...user } = await tx.user.update({
          where: { id: userId },
          data: { password: null, sessionVersion: { increment: 1 } },
          select: { ...userFields, sessionVersion: true },
        });
        return { user: toUser(user), sessionVersion };
      }),
  };
}
