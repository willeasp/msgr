import type { UploadRepository } from '../../application/ports.js';
import { MessageId } from '../../domain/message.js';
import type { Upload } from '../../domain/upload.js';
import { UserId } from '../../domain/user.js';
import type { Prisma, PrismaClient } from './client.js';
import { toMedia, toMediaColumns } from './media-columns.js';

type UploadRow = Prisma.UploadGetPayload<object>;

export function prismaUploadRepository(db: PrismaClient): UploadRepository {
  return {
    async put(upload) {
      const { id, uploaderId, createdAt } = upload;
      const media = toMediaColumns(upload.media);
      // Replaces only its uploader's own: another's keeps the id, and
      // nothing comes back. Its time is UTC whatever the session's zone,
      // as Prisma writes it everywhere else.
      const kept = await db.$queryRaw<{ id: string }[]>`
        INSERT INTO "Upload" (
          "id", "uploaderId", "createdAt",
          "picture", "pictureWidth", "pictureHeight",
          "movie", "movieWidth", "movieHeight", "movieFrames",
          "sound", "soundFrames"
        ) VALUES (
          ${id}, ${uploaderId},
          ${createdAt.toISOString()}::timestamptz AT TIME ZONE 'UTC',
          ${media.picture}, ${media.pictureWidth}::smallint, ${
        media.pictureHeight
      }::smallint,
          ${media.movie}, ${media.movieWidth}::smallint, ${
        media.movieHeight
      }::smallint, ${media.movieFrames}::smallint,
          ${media.sound}, ${media.soundFrames}::smallint
        )
        ON CONFLICT ("id") DO UPDATE SET
          "createdAt" = EXCLUDED."createdAt",
          "picture" = EXCLUDED."picture",
          "pictureWidth" = EXCLUDED."pictureWidth",
          "pictureHeight" = EXCLUDED."pictureHeight",
          "movie" = EXCLUDED."movie",
          "movieWidth" = EXCLUDED."movieWidth",
          "movieHeight" = EXCLUDED."movieHeight",
          "movieFrames" = EXCLUDED."movieFrames",
          "sound" = EXCLUDED."sound",
          "soundFrames" = EXCLUDED."soundFrames"
        WHERE "Upload"."uploaderId" = EXCLUDED."uploaderId"
        RETURNING "id"`;
      return kept.length > 0;
    },

    async findByIds(ids) {
      const rows = await db.upload.findMany({
        where: { id: { in: [...ids] } },
      });
      return rows.map(toUpload);
    },

    async forget(at, uploaderId, keep) {
      await db.$executeRaw`
        DELETE FROM "Upload"
        WHERE "createdAt" < ${at.toISOString()}::timestamptz AT TIME ZONE 'UTC'
          OR "id" IN (
            SELECT "id" FROM "Upload"
            WHERE "uploaderId" = ${uploaderId}
            ORDER BY "createdAt" DESC, "id" DESC
            OFFSET ${keep}
          )`;
    },
  };
}

function toUpload(row: UploadRow): Upload {
  const media = toMedia(row);
  if (!media) throw new Error(`Upload ${row.id} breaks its CHECK`);
  return {
    id: MessageId(row.id),
    uploaderId: UserId(row.uploaderId),
    createdAt: row.createdAt,
    media,
  };
}
