import { SignJWT } from 'jose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UserId, type User } from '../domain/user.js';
import { createJwtTokenService } from './token-service.js';

const secret = 'a-secret-long-enough-for-hs256-signing';
const tokens = createJwtTokenService({
  secret,
  ttlSeconds: 60,
});

const ada = { id: UserId('ada') } as User;

afterEach(() => {
  vi.useRealTimers();
});

describe('JWT token service', () => {
  it('round-trips the user id and the session version', async () => {
    const token = await tokens.issue({ user: ada, sessionVersion: 3 });

    expect(await tokens.verify(token)).toEqual({
      userId: 'ada',
      sessionVersion: 3,
    });
  });

  it('takes a token from before sessions had a version for one of the first', async () => {
    const before = await new SignJWT()
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('ada')
      .setExpirationTime('60s')
      .sign(new TextEncoder().encode(secret));

    expect(await tokens.verify(before)).toEqual({
      userId: 'ada',
      sessionVersion: 0,
    });
  });

  it('rejects an expired token', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const token = await tokens.issue({ user: ada, sessionVersion: 0 });

    vi.advanceTimersByTime(61_000);

    expect(await tokens.verify(token)).toBeNull();
  });

  it('rejects a token signed with "none"', async () => {
    const header = Buffer.from('{"alg":"none"}').toString('base64url');
    const payload = Buffer.from('{"sub":"ada"}').toString('base64url');

    expect(await tokens.verify(`${header}.${payload}.`)).toBeNull();
  });
});
