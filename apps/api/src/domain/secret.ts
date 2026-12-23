/**
 * Whether this could be a secret of Msgr's making, a link's code or a
 * request's id: 128 random bits, base64url-encoded, which nobody can guess.
 */
export const isSecret = (raw: string): boolean =>
  /^[A-Za-z0-9_-]{22}$/.test(raw);
