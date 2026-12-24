import { CombinedGraphQLErrors } from '@apollo/client/errors';
import { describe, expect, it } from 'vitest';
import { refusalOf } from './refusal';

describe('refusalOf', () => {
  it("gives the server's own reason", () => {
    const refused = new CombinedGraphQLErrors({
      errors: [
        { message: 'Invite not found', extensions: { code: 'NOT_FOUND' } },
      ],
    });

    expect(refusalOf(refused)).toEqual({
      code: 'NOT_FOUND',
      message: 'Invite not found',
    });
  });

  it("says the server couldn't be reached when it gave none", () => {
    expect(refusalOf(new TypeError('Load failed'))).toEqual({
      code: null,
      message: 'Could not reach Msgr. Try again in a moment.',
    });
  });
});
