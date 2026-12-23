import { randomBytes, randomInt } from 'node:crypto';
import type { EmailCodes } from '../application/ports.js';
import { EmailCode, type CodeRequestId } from '../domain/email-code.js';

/** An unguessable id of 128 random bits, and eight digits, each as likely as any. */
export const randomEmailCodes: EmailCodes = () => ({
  id: randomBytes(16).toString('base64url') as CodeRequestId,
  code: String(randomInt(10 ** EmailCode.LENGTH)).padStart(
    EmailCode.LENGTH,
    '0'
  ) as EmailCode,
});
