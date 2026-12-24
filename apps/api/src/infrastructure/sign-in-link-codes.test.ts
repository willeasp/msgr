import { describe, expect, it } from 'vitest';
import { SignInLinkCode } from '../domain/sign-in-link.js';
import { randomSignInLinkCodes } from './sign-in-link-codes.js';

describe('randomSignInLinkCodes', () => {
  it('makes codes that read back as valid, and never the same twice', () => {
    const codes = Array.from({ length: 100 }, randomSignInLinkCodes);

    expect(codes.every((code) => SignInLinkCode.parse(code).ok)).toBe(true);
    expect(new Set(codes).size).toBe(100);
  });
});
