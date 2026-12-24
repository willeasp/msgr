-- The tries an email's requests gave in the last day are counted each time it
-- asks for another code (ADR 0021).
CREATE INDEX "EmailCode_email_idx" ON "EmailCode"("email");
