import { describe, expect, it } from 'vitest';
import { newPasswordReset, ResetCode } from './password-reset.js';
import { UserId } from './user.js';

const CODE = 'q7Hk2xZ0aB9cD4eF5gH6iJ';

describe('ResetCode.parse', () => {
  it('accepts a code as the link carries it', () => {
    expect(ResetCode.parse(` ${CODE} `)).toEqual({ ok: true, value: CODE });
  });

  it.each(['', 'short', `${CODE}x`, 'q7Hk2xZ0aB9cD4eF5gH6i!'])(
    'treats %j as a password reset that does not exist',
    (raw) => {
      expect(ResetCode.parse(raw)).toEqual({
        ok: false,
        error: { type: 'NotFound', entity: 'PasswordReset' },
      });
    }
  );
});

describe('newPasswordReset', () => {
  it('lasts a day', () => {
    const now = new Date('2030-01-01T00:00:00.000Z');

    expect(newPasswordReset(CODE as ResetCode, UserId('ada'), now)).toEqual({
      code: CODE,
      userId: 'ada',
      expiresAt: new Date('2030-01-02T00:00:00.000Z'),
    });
  });
});
