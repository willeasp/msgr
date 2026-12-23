import { randomBytes } from 'node:crypto';
import type { SignInLinkCodes } from '../application/ports.js';
import type { SignInLinkCode } from '../domain/sign-in-link.js';

/** 128 random bits, base64url-encoded: 22 characters, unguessable. */
export const randomSignInLinkCodes: SignInLinkCodes = () =>
  randomBytes(16).toString('base64url') as SignInLinkCode;
