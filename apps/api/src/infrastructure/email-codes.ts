import { randomInt } from 'node:crypto';
import type { EmailCodes } from '../application/ports.js';
import { EmailCode, type CodeRequestId } from '../domain/email-code.js';
import { randomSecret } from './random-secret.js';

/** An unguessable id, and eight digits, each as likely as any. */
export const randomEmailCodes: EmailCodes = () => ({
  id: randomSecret() as CodeRequestId,
  code: String(randomInt(10 ** EmailCode.LENGTH)).padStart(
    EmailCode.LENGTH,
    '0'
  ) as EmailCode,
});
