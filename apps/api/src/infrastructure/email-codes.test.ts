import { describe, expect, it } from 'vitest';
import { CodeRequestId, EmailCode } from '../domain/email-code.js';
import { randomEmailCodes } from './email-codes.js';

describe('randomEmailCodes', () => {
  it('makes ids and codes the domain takes, never the same twice', () => {
    const made = Array.from({ length: 200 }, () => randomEmailCodes());

    for (const { id, code } of made) {
      expect(CodeRequestId.parse(id)).toEqual({ ok: true, value: id });
      expect(EmailCode.parse(code)).toEqual({ ok: true, value: code });
    }
    expect(new Set(made.map(({ id }) => id)).size).toBe(made.length);
  });
});
