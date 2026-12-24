-- The note a call leaves in its chat: how many seconds it lasted, or 0 when
-- nobody answered, and whom it rang for in vain. It says nothing else:
-- neither words nor anything attached.
ALTER TABLE "Message" ADD COLUMN "callSeconds" INTEGER,
ADD COLUMN "callMissedBy" TEXT[];

ALTER TABLE "Message" DROP CONSTRAINT "Message_body_check";

ALTER TABLE "Message" ADD CONSTRAINT "Message_body_check" CHECK (
  num_nonnulls("content", "picture", "movie", "sound", "callSeconds") >= 1
  AND num_nonnulls("picture", "movie", "sound") <= 1
  AND ("callSeconds" IS NULL OR num_nonnulls("content", "picture", "movie", "sound") = 0)
  AND "callSeconds" >= 0
  AND ("callSeconds" IS NOT NULL OR COALESCE(cardinality("callMissedBy"), 0) = 0)
  AND num_nonnulls("picture", "pictureWidth", "pictureHeight") IN (0, 3)
  AND "pictureWidth" BETWEEN 1 AND 320
  AND "pictureHeight" BETWEEN 1 AND 320
  AND num_nonnulls("movie", "movieWidth", "movieHeight", "movieFrames") IN (0, 4)
  AND "movieWidth" BETWEEN 1 AND 320
  AND "movieHeight" BETWEEN 1 AND 320
  AND "movieFrames" BETWEEN 1 AND 48
  AND num_nonnulls("sound", "soundFrames") IN (0, 2)
  AND "soundFrames" BETWEEN 2 AND 3001
);

-- Unread messages are counted from these alone, notes told from the rest.
DROP INDEX "Message_chatId_createdAt_id_idx";
CREATE INDEX "Message_chatId_createdAt_id_callSeconds_idx" ON "Message"("chatId", "createdAt", "id", "callSeconds");
DROP INDEX "Message_senderId_chatId_createdAt_id_idx";
CREATE INDEX "Message_senderId_chatId_createdAt_id_callSeconds_idx" ON "Message"("senderId", "chatId", "createdAt", "id", "callSeconds");
