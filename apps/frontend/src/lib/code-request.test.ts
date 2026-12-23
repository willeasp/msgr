import { describe, expect, it } from 'vitest';
import { codeIn, requestFor, type CodeRequest } from './code-request';

describe('codeIn', () => {
  it.each(['01234567', ' 0123 4567 ', '01234567 is your code for Msgr'])(
    'finds the code in %j',
    (typed) => {
      expect(codeIn(typed)).toBe('01234567');
    }
  );

  it.each(['', '0123456', '012345678'])('waits on %j', (typed) => {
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
