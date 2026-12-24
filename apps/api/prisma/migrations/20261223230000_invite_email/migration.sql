-- The one email an invite lets in, when Msgr emailed it there (ADR 0021).
-- Null, as for every invite before, lets anyone in who holds its link.
ALTER TABLE "Invite" ADD COLUMN "email" TEXT;
