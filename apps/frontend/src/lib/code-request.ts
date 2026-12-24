/** The invite someone new is joining with, and what they want to be called. */
export interface Joining {
  readonly inviteCode: string;
  readonly name: string;
}

/** A code asked for by this browser, for it to be typed into. */
export interface CodeRequest {
  /** Goes back to the server with the code, which is no use without it. */
  readonly id: string;
  readonly email: string;
  /** Null when signing in. */
  readonly joining: Joining | null;
  /** By this device's clock, which may be wrong but agrees with itself. */
  readonly askedAt: number;
}

/** As long as the server takes a code (`CODE_LIFETIME_MS`, `domain/email-code.ts`). */
const LIFETIME_MS = 15 * 60_000;

/** How many digits the server's codes have (`EmailCode.LENGTH`, `domain/email-code.ts`). */
export const CODE_LENGTH = 6;

/** A code's digits in what was typed or pasted, however they're spaced; null until they're all there. */
export function codeIn(typed: string): string | null {
  const digits = typed.replace(/\D/g, '');
  return digits.length === CODE_LENGTH ? digits : null;
}

/**
 * The request kept on this device, for the page it was made on: signing in,
 * or one invite's. Null if there's none, or its code no longer works.
 */
export function requestFor(
  kept: string | null,
  inviteCode: string | null,
  now: number
): CodeRequest | null {
  const request = parse(kept);
  return request &&
    (request.joining?.inviteCode ?? null) === inviteCode &&
    now - request.askedAt < LIFETIME_MS
    ? request
    : null;
}

function parse(kept: string | null): CodeRequest | null {
  try {
    return JSON.parse(kept ?? 'null') as CodeRequest | null;
  } catch {
    return null;
  }
}
