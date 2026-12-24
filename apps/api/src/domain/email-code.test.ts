import { describe, expect, it } from 'vitest';
import {
  codeMail,
  CodeRequestId,
  EmailCode,
  newCodeRequest,
  withinTries,
  wrongCode,
} from './email-code.js';
import type { Email } from './user.js';

const ID = 'q7Hk2xZ0aB9cD4eF5gH6iJ' as CodeRequestId;

describe('EmailCode.parse', () => {
  it.each(['012345', ' 012 345 ', '012\n345'])(
    'takes %j, however it was pasted',
    (raw) => {
      expect(EmailCode.parse(raw)).toEqual({ ok: true, value: '012345' });
    }
  );

  it.each(['', '12345', '1234567', '12345a', '１２３４５６'])(
    'refuses %j',
    (raw) => {
      expect(EmailCode.parse(raw)).toEqual({
        ok: false,
        error: {
          type: 'InvalidInput',
          field: 'code',
          reason: 'A code is 6 digits',
        },
      });
    }
  );
});

describe('CodeRequestId.parse', () => {
  it('takes an id as it was given', () => {
    expect(CodeRequestId.parse(ID)).toEqual({ ok: true, value: ID });
  });

  it.each(['', 'made-up', `${ID}x`])(
    'answers %j as it does a wrong code',
    (raw) => {
      expect(CodeRequestId.parse(raw)).toEqual({
        ok: false,
        error: wrongCode(),
      });
    }
  );
});

describe('withinTries', () => {
  const now = new Date('2030-01-01T00:00:00.000Z');
  const good = {
    triesLeft: 5,
    expiresAt: new Date('2030-01-01T00:00:00.001Z'),
  };
  const expired = (triesLeft: number) => ({ triesLeft, expiresAt: now });

  it('counts every try of a good request, used or not', () => {
    const six = Array(6).fill(good);

    expect(withinTries(six, now)).toBe(true);
    expect(withinTries([...six, good], now)).toBe(false);
    expect(withinTries([...six, { ...good, triesLeft: 0 }], now)).toBe(false);
  });

  it('counts only the tries used on one that expired', () => {
    const five = Array(5).fill(good);

    expect(withinTries([...five, good, expired(5)], now)).toBe(true);
    expect(withinTries([...five, good, expired(4)], now)).toBe(false);
    expect(withinTries([...five, expired(0)], now)).toBe(true);
  });
});

describe('newCodeRequest', () => {
  it('lasts a quarter of an hour', () => {
    const code = '012345' as EmailCode;
    const email = 'ada@example.com' as Email;

    expect(
      newCodeRequest(
        { id: ID, code },
        email,
        new Date('2030-01-01T00:00:00.000Z')
      )
    ).toEqual({
      id: ID,
      code,
      email,
      expiresAt: new Date('2030-01-01T00:15:00.000Z'),
    });
  });
});

describe('codeMail', () => {
  it('says the code first, and on a line of its own', () => {
    const { subject, text } = codeMail('012345' as EmailCode);

    expect(subject).toMatch(/^012345 /);
    expect(text.split('\n')).toContain('012345');
    expect(text).toContain('15 minutes');
  });
});
