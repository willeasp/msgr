import { describe, expect, it } from 'vitest';
import { codeIn, requestFor, type CodeRequest } from './code-request';

describe('codeIn', () => {
  it.each([
    '012345',
    ' 012 345 ',
    '012345 is your code for Msgr',
    // Copied from a mail app that took it for a phone number.
    'tel:012345',
  ])('finds the code in %j', (typed) => {
    expect(codeIn(typed)).toBe('012345');
  });

  it.each(['', '01234', '0123456'])('waits on %j', (typed) => {
    expect(codeIn(typed)).toBeNull();
  });
});

describe('requestFor', () => {
  const MINUTE = 60_000;
  const signingIn: CodeRequest = {
    id: 'request',
    email: 'ada@example.com',
    joining: null,
    askedAt: 0,
  };
  const joining: CodeRequest = {
    ...signingIn,
    joining: { inviteCode: 'invite', name: 'Ada' },
  };

  it('is kept for as long as its code works', () => {
    const kept = JSON.stringify(signingIn);

    expect(requestFor(kept, null, 14 * MINUTE)).toEqual(signingIn);
    expect(requestFor(kept, null, 15 * MINUTE)).toBeNull();
  });

  it('shows only on the page it was made on', () => {
    const kept = JSON.stringify(joining);

    expect(requestFor(kept, 'invite', MINUTE)).toEqual(joining);
    expect(requestFor(kept, 'another', MINUTE)).toBeNull();
    expect(requestFor(kept, null, MINUTE)).toBeNull();
  });

  it.each([null, '', 'null', '{'])('is nothing when %j is kept', (kept) => {
    expect(requestFor(kept, null, 0)).toBeNull();
  });
});
