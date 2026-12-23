// Gives someone who forgot their password a new, random one, and prints it to
// pass on to them: `npm run reset-password -- ada@example.com`.
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { Email, NewPassword } from '../src/domain/user.js';
import { hashPassword } from '../src/infrastructure/password-hasher.js';
import { PrismaClient } from '../src/infrastructure/prisma/client.js';
import { prismaUserRepository } from '../src/infrastructure/prisma/user.repository.js';

const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

function fail(reason: string): never {
  console.error(reason);
  process.exit(1);
}

const email = Email.parse(process.argv[2] ?? '');
if (!email.ok) fail('Usage: npm run reset-password -- <their email>');

// 80 random bits as five groups of hex: easy to read out and to type.
const groups = randomBytes(10).toString('hex').match(/.{4}/g) ?? [];
const password = NewPassword.parse(groups.join('-'));
if (!password.ok) throw new Error(password.error.reason);

const db = new PrismaClient();
const user = await prismaUserRepository(db).savePassword(
  email.value,
  await hashPassword(password.value)
);
await db.$disconnect();

if (!user) fail(`Nobody has signed up with ${email.value}.`);
console.log(
  `🔑 New password for ${user.name} (${user.email}):\n   ${password.value}`
);
