import { describe, expect, it } from 'vitest';
import { newSignInLink, SignInLinkCode } from './sign-in-link.js';
import { UserId } from './user.js';

const CODE = 'q7Hk2xZ0aB9cD4eF5gH6iJ';

describe('SignInLinkCode.parse', () => {
  it('accepts a code as the link carries it', () => {
    expect(SignInLinkCode.parse(` ${CODE} `)).toEqual({
      ok: true,
      value: CODE,
    });
  });

  it.each(['', 'short', `${CODE}x`, 'q7Hk2xZ0aB9cD4eF5gH6i!'])(
    'treats %j as a sign-in link that does not exist',
    (raw) => {
      expect(SignInLinkCode.parse(raw)).toEqual({
        ok: false,
        error: { type: 'NotFound', entity: 'SignInLink' },
      });
    }
  );
});

describe('newSignInLink', () => {
  it('lasts a day', () => {
    const now = new Date('2030-01-01T00:00:00.000Z');

    expect(newSignInLink(CODE as SignInLinkCode, UserId('ada'), now)).toEqual({
      code: CODE,
      userId: 'ada',
      expiresAt: new Date('2030-01-02T00:00:00.000Z'),
    });
  });
});
