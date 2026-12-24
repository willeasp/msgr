import type { InviteCodes } from '../application/ports.js';
import type { InviteCode } from '../domain/invite.js';
import { randomSecret } from './random-secret.js';

export const randomInviteCodes: InviteCodes = () =>
  randomSecret() as InviteCode;
