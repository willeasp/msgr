import { describe, expect, it } from 'vitest';
import { ResetCode } from '../domain/password-reset.js';
import { randomResetCodes } from './reset-codes.js';

describe('randomResetCodes', () => {
  it('makes codes that read back as valid, and never the same twice', () => {
    const codes = Array.from({ length: 100 }, randomResetCodes);

    expect(codes.every((code) => ResetCode.parse(code).ok)).toBe(true);
    expect(new Set(codes).size).toBe(100);
  });
});
