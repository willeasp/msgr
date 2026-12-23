import { randomBytes } from 'node:crypto';
import type { ResetCodes } from '../application/ports.js';
import type { ResetCode } from '../domain/password-reset.js';

/** 128 random bits, base64url-encoded: 22 characters, unguessable. */
export const randomResetCodes: ResetCodes = () =>
  randomBytes(16).toString('base64url') as ResetCode;
