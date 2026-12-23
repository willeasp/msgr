import type { InviteRepository } from '../../application/ports.js';
import { err, ok } from '../../domain/result.js';
import { UserId } from '../../domain/user.js';
import { toUser, userFields } from './user.repository.js';
import type { PrismaClient } from './client.js';
import { codeHash as hashOf } from './code-hash.js';
import { isUniqueViolation } from './unique-violation.js';

const sentBy = ({ invitedById }: { invitedById: string | null }) =>
  invitedById === null ? null : UserId(invitedById);

/** Thrown inside the transaction to roll it back. */
class Abort extends Error {
  constructor(readonly reason: 'InviteUnavailable' | 'EmailTaken') {
    super(reason);
  }
}

export function prismaInviteRepository(db: PrismaClient): InviteRepository {
  return {
    async create({ code, invitedBy, expiresAt }) {
      await db.invite.create({
        data: { codeHash: hashOf(code), invitedById: invitedBy, expiresAt },
      });
    },

    async findRedeemable(code, at) {
      const row = await db.invite.findUnique({
        where: { codeHash: hashOf(code), usedAt: null, expiresAt: { gt: at } },
        select: { invitedById: true },
      });
      return row && { invitedBy: sentBy(row) };
    },

    async redeem(code, { email, name, passwordHash }, at) {
      const codeHash = hashOf(code);
      try {
        const row = await db.$transaction(async (tx) => {
          // Claiming first, conditionally, is what makes an invite single-use
          // even when two people redeem it at once.
          const claimed = await tx.invite.updateMany({
            where: { codeHash, usedAt: null, expiresAt: { gt: at } },
            data: { usedAt: at },
          });
          if (claimed.count === 0) throw new Abort('InviteUnavailable');

          const { sessionVersion, ...user } = await tx.user
            .create({
              data: { email, name, password: passwordHash },
              select: { ...userFields, sessionVersion: true },
            })
            .catch((error: unknown) => {
              throw isUniqueViolation(error) ? new Abort('EmailTaken') : error;
            });
          const { invitedById } = await tx.invite.update({
            where: { codeHash },
            data: { usedById: user.id },
            select: { invitedById: true },
          });
          return { user, sessionVersion, invitedById };
        });
        return ok({
          user: toUser(row.user),
          sessionVersion: row.sessionVersion,
          invitedBy: sentBy(row),
        });
      } catch (error) {
        if (error instanceof Abort) return err(error.reason);
        throw error;
      }
    },
  };
}
