-- Codes emailed to prove an address, for signing in and joining (ADR 0021).
-- Holds hashes, of the request's id and of the code with it, never either.
CREATE TABLE "EmailCode" (
    "idHash" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "triesLeft" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailCode_pkey" PRIMARY KEY ("idHash")
);

-- Every request clears those expired, however many there are.
CREATE INDEX "EmailCode_expiresAt_idx" ON "EmailCode"("expiresAt");

-- Whoever joins with a code has no password, nor has anyone a sign-in link let
-- back in. Everyone else keeps theirs until passwords go altogether.
ALTER TABLE "User" ALTER COLUMN "password" DROP NOT NULL;
