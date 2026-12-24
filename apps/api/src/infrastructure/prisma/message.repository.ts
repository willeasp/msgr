import type { MessageRepository } from '../../application/ports.js';
import { ChatId } from '../../domain/chat.js';
import {
  bodyOf,
  callBody,
  MessageId,
  type Message,
  type MessageContent,
} from '../../domain/message.js';
import { UserId } from '../../domain/user.js';
import { Prisma, type PrismaClient } from './client.js';
import {
  mediaBytesFields,
  mediaSizeFields,
  toMediaBytes,
  toMediaColumns,
  toMediaSize,
} from './media-columns.js';
import { isUniqueViolation } from './unique-violation.js';

/** A kept message: its media's sizes, never their bytes (`findMedia`). */
const messageFields = {
  id: true,
  chatId: true,
  senderId: true,
  content: true,
  ...mediaSizeFields,
  callSeconds: true,
  callMissedBy: true,
  createdAt: true,
} satisfies Prisma.MessageSelect;

type MessageRow = Prisma.MessageGetPayload<{ select: typeof messageFields }>;

const COLUMNS = Prisma.raw(
  Object.keys(messageFields)
    .map((column) => `"${column}"`)
    .join(', ')
);

export function prismaMessageRepository(db: PrismaClient): MessageRepository {
  return {
    async findByIds(ids) {
      const rows = await db.message.findMany({
        where: { id: { in: [...ids] } },
        select: messageFields,
      });
      return rows.map(toMessage);
    },

    async findPages(chatIds, page) {
      if (chatIds.length === 0) return [];
      // A cursor counts only within the same chat: from any other, or none,
      // it finds nothing.
      const window =
        page.kind === 'newest'
          ? Prisma.empty
          : Prisma.sql`
            AND ("createdAt", "id") ${Prisma.raw(
              page.kind === 'before' ? '<' : '>'
            )} (
              SELECT "createdAt", "id" FROM "Message"
              WHERE "id" = ${page.cursor} AND "chatId" = chat.id
            )`;
      // Each chat's newest first, straight down its (chatId, createdAt, id, …)
      // index and no further than the page: a long history costs nothing.
      const rows = await db.$queryRaw<MessageRow[]>`
        SELECT page.* FROM (
          SELECT DISTINCT unnest(ARRAY[${Prisma.join(chatIds)}]::text[]) AS id
        ) AS chat
        CROSS JOIN LATERAL (
          SELECT ${COLUMNS} FROM "Message"
          WHERE "chatId" = chat.id ${window}
          ORDER BY "createdAt" DESC, "id" DESC
          LIMIT ${page.limit}
        ) AS page
        ORDER BY page."chatId", page."createdAt", page."id"`;
      return rows.map(toMessage);
    },

    async findMedia(ids) {
      const rows = await db.message.findMany({
        where: { id: { in: [...ids] } },
        select: { id: true, ...mediaBytesFields },
      });
      return rows.flatMap(({ id, ...row }) => {
        const media = toMediaBytes(row);
        return media ? [{ messageId: MessageId(id), ...media }] : [];
      });
    },

    async append(message) {
      const { id, chatId, senderId, createdAt, content, media, call } = message;
      const body = {
        content,
        ...toMediaColumns(media),
        ...(call && {
          callSeconds: call.seconds ?? 0,
          callMissedBy: [...call.missedBy],
        }),
      };
      try {
        const [row] = await db.$transaction([
          db.message.create({
            // The sender's chosen id, or Prisma's own when there's none.
            data: { id, chatId, senderId, createdAt, ...body },
            select: messageFields,
          }),
          db.chat.update({
            where: { id: chatId },
            data: { updatedAt: createdAt },
            select: { id: true },
          }),
          // Its upload is in it now, and is no one's to take again.
          ...(id
            ? [db.upload.deleteMany({ where: { id, uploaderId: senderId } })]
            : []),
        ]);
        return toMessage(row);
      } catch (error) {
        // The id the sender chose is a message's already: theirs, sent
        // before, or the same send a moment ago.
        if (id && isUniqueViolation(error)) return null;
        throw error;
      }
    },
  };
}

function toMessage(row: MessageRow): Message {
  const sent = {
    id: MessageId(row.id),
    chatId: ChatId(row.chatId),
    senderId: UserId(row.senderId),
    createdAt: row.createdAt,
  };
  // A call nobody answered lasted no time; one somebody did, a second at least.
  if (row.callSeconds !== null) {
    return {
      ...sent,
      ...callBody({
        seconds: row.callSeconds || null,
        missedBy: row.callMissedBy.map(UserId),
      }),
    };
  }
  const body = bodyOf(row.content as MessageContent | null, toMediaSize(row));
  if (!body) throw new Error(`Message ${row.id} breaks its CHECK`);
  return { ...sent, ...body, call: null };
}
