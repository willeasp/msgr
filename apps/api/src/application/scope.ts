import { createAdminService, type AdminService } from './admin.service.js';
import { createAuthService, type AuthService } from './auth.service.js';
import { createCallService, type CallService } from './call.service.js';
import { createChatService, type ChatService } from './chat.service.js';
import { createGifService, type GifService } from './gif.service.js';
import { createInviteService, type InviteService } from './invite.service.js';
import {
  createLinkPreviewService,
  type LinkPreviewService,
} from './link-preview.service.js';
import { createLoaders, type LoaderOptions, type Loaders } from './loaders.js';
import {
  createMessageService,
  type MessageService,
} from './message.service.js';
import {
  createPasswordResetService,
  type PasswordResetService,
} from './password-reset.service.js';
import type { Dependencies } from './ports.js';
import { createPushService, type PushService } from './push.service.js';
import { createUserService, type UserService } from './user.service.js';

export interface Services {
  readonly auth: AuthService;
  readonly users: UserService;
  readonly chats: ChatService;
  readonly calls: CallService;
  readonly messages: MessageService;
  readonly invites: InviteService;
  readonly passwordResets: PasswordResetService;
  readonly linkPreviews: LinkPreviewService;
  readonly gifs: GifService;
  readonly push: PushService;
  readonly admin: AdminService;
}

/** One operation's worth of application: services and loaders sharing one cache. */
export interface Scope {
  readonly services: Services;
  readonly loaders: Loaders;
}

export function createScope(deps: Dependencies, options: LoaderOptions): Scope {
  const loaders = createLoaders(deps.repositories, options);
  return {
    loaders,
    services: {
      auth: createAuthService(deps, loaders),
      users: createUserService(deps),
      chats: createChatService(deps, loaders),
      calls: createCallService(deps, loaders),
      messages: createMessageService(deps, loaders),
      invites: createInviteService(deps),
      passwordResets: createPasswordResetService(deps, loaders),
      linkPreviews: createLinkPreviewService(deps, loaders),
      gifs: createGifService(deps),
      push: createPushService(deps),
      admin: createAdminService(deps),
    },
  };
}
