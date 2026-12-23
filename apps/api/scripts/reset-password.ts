// Prints a single-use link for someone who forgot their password to choose a
// new one: `npm run reset-password -- ada@example.com`. Admins make the same
// link in the app; this one is for an admin who forgot their own.
import { existsSync } from 'node:fs';
import { newPasswordReset } from '../src/domain/password-reset.js';
import { Email } from '../src/domain/user.js';
import { PrismaClient } from '../src/infrastructure/prisma/client.js';
import { prismaPasswordResetRepository } from '../src/infrastructure/prisma/password-reset.repository.js';
import { prismaUserRepository } from '../src/infrastructure/prisma/user.repository.js';
import { randomResetCodes } from '../src/infrastructure/reset-codes.js';

const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

function fail(reason: string): never {
  console.error(reason);
  process.exit(1);
}

const email = Email.parse(process.argv[2] ?? '');
if (!email.ok) fail('Usage: npm run reset-password -- <their email>');

const db = new PrismaClient();
const found = await prismaUserRepository(db).findCredentials(email.value);
if (!found) fail(`Nobody has signed up with ${email.value}.`);
const { user } = found;
const reset = newPasswordReset(randomResetCodes(), user.id, new Date());
await prismaPasswordResetRepository(db).save(reset);
await db.$disconnect();

const site = process.env['CORS_ORIGIN'] ?? 'http://localhost:4200';
console.log(
  `🔑 New password link for ${
    user.name
  }, single use, valid until ${reset.expiresAt.toUTCString()}:\n` +
    `   ${site}/reset/${reset.code}`
);
