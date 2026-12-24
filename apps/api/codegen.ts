import type { CodegenConfig } from '@graphql-codegen/cli';

// Paths are relative to the workspace root, where Nx runs codegen.
const config: CodegenConfig = {
  schema: 'apps/api/src/graphql/schema.ts',
  generates: {
    'apps/api/src/graphql/__generated__/resolvers.ts': {
      plugins: ['typescript', 'typescript-resolvers'],
      config: {
        contextType: '../context.js#Context',
        // Resolvers take and return domain entities; field resolvers walk relations.
        mappers: {
          Admin: '../../domain/admin.js#Admin',
          AuthPayload: '../../domain/user.js#Session',
          Call: '../../domain/call.js#Call',
          CallNote: '../../domain/call.js#CallNote',
          ChannelListing: '../../domain/chat.js#ChannelChat',
          Chat: '../../domain/chat.js#Chat',
          Gif: '../../domain/gif.js#Gif',
          GifPage: '../../domain/gif.js#GifPage',
          ChatAdded: '../../domain/chat.js#ChatAdded',
          Invite: '../../domain/invite.js#Invite',
          LinkPreview: '../../domain/link-preview.js#LinkPreview',
          Message: '../../domain/message.js#Message',
          MessageRead: '../../domain/read.js#Read',
          Movie: '../media.js#ServedMovie',
          PasswordReset: '../../domain/password-reset.js#PasswordReset',
          Picture: '../media.js#ServedPicture',
          Typing: '../../domain/typing.js#Typing',
          SignUpPayload: '../../application/auth.service.js#Welcome',
          Sound: '../media.js#ServedSound',
          Storage: '../../domain/storage.js#StorageReport',
          StoredContent: '../../domain/storage.js#StoredContent',
          User: '../../domain/user.js#User',
        },
        mapperTypeSuffix: 'Model',
        // As the domain names them (MediaPart): the schema's enum resolver maps them.
        enumValues: {
          MediaPart: { PICTURE: 'picture', MOVIE: 'movie', SOUND: 'sound' },
        },
        scalars: { DateTime: 'Date' },
        strictScalars: true,
        useTypeImports: true,
      },
    },
  },
};

export default config;
