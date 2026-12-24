import { describe, expect, it } from 'vitest';
import {
  codeMail,
  CodeRequestId,
  EmailCode,
  newCodeRequest,
  wrongCode,
} from './email-code.js';
import type { Email } from './user.js';

const ID = 'q7Hk2xZ0aB9cD4eF5gH6iJ' as CodeRequestId;

describe('EmailCode.parse', () => {
  it.each(['01234567', ' 0123 4567 ', '0123\n4567'])(
    'takes %j, however it was pasted',
    (raw) => {
      expect(EmailCode.parse(raw)).toEqual({ ok: true, value: '01234567' });
    }
  );

  it.each(['', '1234567', '123456789', '1234567a', '１２３４５６７８'])(
    'refuses %j',
    (raw) => {
      expect(EmailCode.parse(raw)).toEqual({
        ok: false,
        error: {
          type: 'InvalidInput',
          field: 'code',
          reason: 'A code is 8 digits',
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

describe('newCodeRequest', () => {
  it('lasts a quarter of an hour', () => {
    const code = '01234567' as EmailCode;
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
    const { subject, text } = codeMail('01234567' as EmailCode);

    expect(subject).toMatch(/^01234567 /);
    expect(text.split('\n')).toContain('01234567');
    expect(text).toContain('15 minutes');
  });
});
