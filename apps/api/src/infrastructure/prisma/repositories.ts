import type { Repositories } from '../../application/ports.js';
import { prismaChatRepository } from './chat.repository.js';
import type { PrismaClient } from './client.js';
import { prismaEmailCodeRepository } from './email-code.repository.js';
import { prismaInviteRepository } from './invite.repository.js';
import { prismaMessageRepository } from './message.repository.js';
import { prismaSignInLinkRepository } from './sign-in-link.repository.js';
import { prismaReadRepository } from './read.repository.js';
import { prismaUploadRepository } from './upload.repository.js';
import { prismaPushSubscriptionRepository } from './push-subscription.repository.js';
import { prismaUserRepository } from './user.repository.js';

export const prismaRepositories = (db: PrismaClient): Repositories => ({
  users: prismaUserRepository(db),
  chats: prismaChatRepository(db),
  messages: prismaMessageRepository(db),
  uploads: prismaUploadRepository(db),
  reads: prismaReadRepository(db),
  invites: prismaInviteRepository(db),
  emailCodes: prismaEmailCodeRepository(db),
  signInLinks: prismaSignInLinkRepository(db),
  pushSubscriptions: prismaPushSubscriptionRepository(db),
});
