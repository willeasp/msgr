import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Ports } from './application/ports.js';
import { createSwitchboard } from './application/switchboard.js';
import { parseConfig } from './config.js';
import { startServer } from './graphql/server.js';
import { createPubSubMessageEvents } from './infrastructure/message-events.js';
import { createPubSubCallEvents } from './infrastructure/call-events.js';
import { callCounter } from './infrastructure/call-counter.js';
import { createPubSubChatEvents } from './infrastructure/chat-events.js';
import { createPubSubProfileEvents } from './infrastructure/profile-events.js';
import { createPubSubTypingEvents } from './infrastructure/typing-events.js';
import { cachedLinkPreviewer } from './infrastructure/cached-link-previewer.js';
import { randomEmailCodes } from './infrastructure/email-codes.js';
import { randomInviteCodes } from './infrastructure/invite-codes.js';
import { createGiphy } from './infrastructure/giphy.js';
import { createMemoryLiveSessions } from './infrastructure/live-sessions.js';
import { createLinkPreviewer } from './infrastructure/link-previewer.js';
import { consoleMailer, createResendMailer } from './infrastructure/mailer.js';
import { createBcryptPasswordHasher } from './infrastructure/password-hasher.js';
import {
  createWebPushSender,
  noPushSender,
} from './infrastructure/push-sender.js';
import { PrismaClient } from './infrastructure/prisma/client.js';
import { migrate } from './infrastructure/prisma/migrations.js';
import { prismaRepositories } from './infrastructure/prisma/repositories.js';
import { prismaStorageGauge } from './infrastructure/prisma/storage-gauge.js';
import { randomSignInLinkCodes } from './infrastructure/sign-in-link-codes.js';
import { createMemoryThrottle } from './infrastructure/throttle.js';
import { createJwtTokenService } from './infrastructure/token-service.js';
import { traced, tracedRepositories } from './infrastructure/traced.js';
import { createMemoryWatching } from './infrastructure/watching.js';
import { zlibPictureCodec } from './infrastructure/zlib-picture-codec.js';

// The composition root: the only place that knows which adapter fills which port.

const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const config = parseConfig(process.env);
if (!config.ok) {
  console.error(`Invalid configuration:\n  - ${config.error.join('\n  - ')}`);
  process.exit(1);
}

// Before anything that measures itself, and loaded only when there's somewhere
// to send: loading it takes the free instance over a second (ADR 0022).
const telemetry = config.value.telemetry
  ? (await import('./infrastructure/telemetry.js')).startTelemetry(
      config.value.telemetry
    )
  : null;
/** Ends the process once what it measured and logged last has been sent. */
const exit = async (code: number) => {
  await telemetry?.stop();
  process.exit(code);
};
if (telemetry) {
  // Node would end at once, and nobody but its own log would hear why. Not
  // `once`: another while the first is being sent would do just that.
  let ending: Promise<void> | undefined;
  process.on('uncaughtException', (error) => {
    console.error('Crashed:', error);
    ending ??= exit(1);
  });
}

const push = config.value.push;
if (!push) {
  console.warn(
    'Push notifications are off: set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY to turn them on.'
  );
}

const mail = config.value.mail;
if (!mail) {
  console.warn(
    'Emails are printed here rather than sent: set RESEND_API_KEY and MAIL_FROM to send them.'
  );
}

const giphyKey = config.value.giphyKey;
if (!giphyKey) {
  console.warn('GIFs are off: set GIPHY_API_KEY to turn them on.');
}

/** Milliseconds since the process started, to see where a wake's time goes. */
const since = () => `${Math.round(performance.now())} ms`;
const prisma = (path: string) =>
  fileURLToPath(new URL(`../prisma/${path}`, import.meta.url));

const db = new PrismaClient();
// Brings the database up to date while the server already answers: the app
// and /healthz at once, GraphQL as soon as this is done.
const ready = migrate(db, {
  dir: prisma('migrations'),
  schema: prisma('schema.prisma'),
});
ready.then(
  (applied) =>
    console.log(
      applied.length > 0
        ? `Applied ${applied.join(', ')} (${since()})`
        : `Database up to date (${since()})`
    ),
  (error: unknown) => {
    console.error('Could not bring the database up to date:', error);
    return exit(1);
  }
);

const clock = () => new Date();
const ports: Ports = {
  repositories: tracedRepositories(prismaRepositories(db)),
  passwords: traced('passwords', createBcryptPasswordHasher()),
  tokens: createJwtTokenService({
    secret: config.value.jwtSecret,
    ttlSeconds: config.value.sessionTtlSeconds,
  }),
  events: createPubSubMessageEvents(),
  chatEvents: createPubSubChatEvents(),
  profileEvents: createPubSubProfileEvents(),
  typingEvents: createPubSubTypingEvents(),
  callEvents: createPubSubCallEvents(),
  countCall: callCounter(),
  clock,
  inviteCodes: randomInviteCodes,
  signInLinkCodes: randomSignInLinkCodes,
  emailCodes: randomEmailCodes,
  mailer: mail
    ? traced('mail', createResendMailer(mail), ['refused'])
    : consoleMailer,
  // Ten tries per email every fifteen minutes is plenty for a person and
  // hopeless for someone guessing passwords.
  throttle: createMemoryThrottle({
    limit: 10,
    windowMs: 15 * 60 * 1000,
    clock,
  }),
  site: config.value.corsOrigin,
  // Six codes per email every four hours: enough for someone whose mail is
  // slow, too few to fill an inbox or the mail service's daily allowance.
  mailThrottle: createMemoryThrottle({
    limit: 6,
    windowMs: 4 * 60 * 60 * 1000,
    clock,
  }),
  // Out of the 100 mails a day Resend sends for nothing.
  inviteMailThrottle: createMemoryThrottle({
    limit: 40,
    windowMs: 24 * 60 * 60 * 1000,
    clock,
  }),
  linkPreviewer: cachedLinkPreviewer(
    traced('links', createLinkPreviewer()),
    clock
  ),
  giphy: giphyKey ? traced('giphy', createGiphy({ apiKey: giphyKey })) : null,
  pictures: zlibPictureCodec,
  pushSender: push
    ? traced('push', createWebPushSender(push), ['gone'])
    : noPushSender,
  pushKey: push?.publicKey ?? null,
  watching: createMemoryWatching(),
  liveSessions: createMemoryLiveSessions(),
  stunUrl: config.value.stunUrl,
  admins: config.value.admins,
  storageGauge: traced('storage', prismaStorageGauge(db)),
  storageLimit: config.value.storageLimit,
};
const server = await startServer(
  { ...ports, switchboard: createSwitchboard(ports) },
  config.value,
  ready
);
console.log(`🚀 Listening at ${server.url} (${since()})`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    // A migration under way finishes first: one cut off half-way would leave
    // the database refusing every later start.
    await ready.catch(() => undefined);
    await server.stop();
    await db.$disconnect();
    await exit(0);
  });
}
