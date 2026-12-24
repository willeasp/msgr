import { randomBytes } from 'node:crypto';

/** 128 random bits, base64url-encoded: 22 characters, unguessable (`isSecret`). */
export const randomSecret = (): string => randomBytes(16).toString('base64url');
