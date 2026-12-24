import { SignJWT } from 'jose';

/** What the e2e's server signs sessions with. */
export const JWT_SECRET = 'e2e-only-secret-that-is-at-least-32-characters';

/**
 * A session for one of the seed's people, by their email, as the server makes
 * them (apps/api/src/infrastructure/token-service.ts). Signing in takes a
 * code by email, of which an address gets only a few, so the specs that
 * aren't about signing in start with one of these.
 */
export const sessionFor = (email: string): Promise<string> =>
  new SignJWT({ sessionVersion: 0 })
    .setProtectedHeader({ alg: 'HS256' })
    // The seed's id for them (apps/api/prisma/seed.ts).
    .setSubject(`seed-${email.split('@')[0]}`)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(JWT_SECRET));
