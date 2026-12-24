// Prints a single-use link that signs someone in who can't get at their email:
// `npm run sign-in-link -- ada@example.com`. Admins make the same link in the
// app; this one is for an admin locked out themselves.
import { existsSync } from 'node:fs';
import { newSignInLink } from '../src/domain/sign-in-link.js';
import { Email } from '../src/domain/user.js';
import { PrismaClient } from '../src/infrastructure/prisma/client.js';
import { prismaSignInLinkRepository } from '../src/infrastructure/prisma/sign-in-link.repository.js';
import { prismaUserRepository } from '../src/infrastructure/prisma/user.repository.js';
import { randomSignInLinkCodes } from '../src/infrastructure/sign-in-link-codes.js';

const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

function fail(reason: string): never {
  console.error(reason);
  process.exit(1);
}

const email = Email.parse(process.argv[2] ?? '');
if (!email.ok) fail('Usage: npm run sign-in-link -- <their email>');

const db = new PrismaClient();
const found = await prismaUserRepository(db).findCredentials(email.value);
if (!found) fail(`Nobody has signed up with ${email.value}.`);
const { user } = found;
const link = newSignInLink(randomSignInLinkCodes(), user.id, new Date());
await prismaSignInLinkRepository(db).save(link);
await db.$disconnect();

const site = process.env['CORS_ORIGIN'] ?? 'http://localhost:4200';
console.log(
  `🔑 Sign-in link for ${
    user.name
  }, single use, valid until ${link.expiresAt.toUTCString()}:\n` +
    `   ${site}/reset/${link.code}`
);
