-- Password resets: a single-use way back in for someone who forgot their
-- password (ADR 0019), one each. Holds a hash of the code, never the code.
CREATE TABLE "PasswordReset" (
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PasswordReset_pkey" PRIMARY KEY ("userId")
);

CREATE UNIQUE INDEX "PasswordReset_codeHash_key" ON "PasswordReset"("codeHash");

ALTER TABLE "PasswordReset" ADD CONSTRAINT "PasswordReset_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Every session carries this number and is good only while it's still the
-- user's: a reset raises it, ending those from before. Sessions already out
-- carry none, which counts as 0.
ALTER TABLE "User" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;

-- An invite nobody sent is one from the command line, and may sign up an
-- admin's email: so one whose sender goes, goes too, rather than pass for one.
ALTER TABLE "Invite" DROP CONSTRAINT "Invite_invitedById_fkey";
ALTER TABLE "Invite" ADD CONSTRAINT "Invite_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
