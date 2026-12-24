import type { UserRepository } from '../../application/ports.js';
import { err, ok } from '../../domain/result.js';
import {
  UserId,
  type Avatar,
  type Email,
  type PasswordHash,
  type User,
} from '../../domain/user.js';
import type { Prisma, PrismaClient } from './client.js';
import { isUniqueViolation } from './unique-violation.js';

export const userFields = {
  id: true,
  email: true,
  name: true,
  avatar: true,
} satisfies Prisma.UserSelect;

type UserRow = Prisma.UserGetPayload<{ select: typeof userFields }>;

export function prismaUserRepository(db: PrismaClient): UserRepository {
  return {
    async findByIds(ids) {
      const rows = await db.user.findMany({
        where: { id: { in: [...ids] } },
        select: userFields,
      });
      return rows.map(toUser);
    },

    async findCredentials(email) {
      const row = await db.user.findUnique({
        where: { email },
        select: { ...userFields, password: true, sessionVersion: true },
      });
      return (
        row && {
          user: toUser(row),
          sessionVersion: row.sessionVersion,
          passwordHash: row.password as PasswordHash | null,
        }
      );
    },

    async findBySession({ userId, sessionVersion }) {
      const row = await db.user.findUnique({
        where: { id: userId, sessionVersion },
        select: userFields,
      });
      return row && toUser(row);
    },

    async saveProfile(id, { name, avatar }) {
      const row = await db.user.update({
        where: { id },
        data: { name, avatar: avatar?.deflated ?? null },
        select: userFields,
      });
      return toUser(row);
    },

    async saveEmail(id, email) {
      try {
        const row = await db.user.update({
          where: { id },
          data: { email },
          select: userFields,
        });
        return ok(toUser(row));
      } catch (error) {
        if (isUniqueViolation(error)) return err('EmailTaken');
        throw error;
      }
    },

    async search(term, { limit }) {
      // Prisma hands `contains` to LIKE as-is; escape so "%" and "_" match literally.
      const literal = term.replace(/[\\%_]/g, '\\$&');
      const rows = await db.user.findMany({
        where: {
          OR: [
            { name: { contains: literal, mode: 'insensitive' } },
            { email: { contains: literal, mode: 'insensitive' } },
          ],
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: limit,
        select: userFields,
      });
      return rows.map(toUser);
    },
  };
}

export const toUser = (row: UserRow): User => ({
  id: UserId(row.id),
  email: row.email as Email,
  name: row.name,
  // Checked when it was saved; always this size.
  avatar:
    row.avatar &&
    ({
      width: 64,
      height: 64,
      deflated: new Uint8Array(row.avatar),
    } as Avatar),
});
