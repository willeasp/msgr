import type { SignInLinkCodes } from '../application/ports.js';
import type { SignInLinkCode } from '../domain/sign-in-link.js';
import { randomSecret } from './random-secret.js';

export const randomSignInLinkCodes: SignInLinkCodes = () =>
  randomSecret() as SignInLinkCode;
