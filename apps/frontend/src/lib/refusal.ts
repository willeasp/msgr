import { CombinedGraphQLErrors } from '@apollo/client/errors';

/** Why something didn't work, in words people can act on. */
export interface Refusal {
  /** What kind of no it was ("NOT_FOUND"); null when the server never answered. */
  readonly code: string | null;
  readonly message: string;
}

/** The server's own reason if it gave one, else that it couldn't be reached. */
export function refusalOf(error: unknown): Refusal {
  const first = CombinedGraphQLErrors.is(error) ? error.errors[0] : undefined;
  if (!first) {
    return {
      code: null,
      message: 'Could not reach Msgr. Try again in a moment.',
    };
  }
  const code = first.extensions?.['code'];
  return {
    code: typeof code === 'string' ? code : null,
    message: first.message,
  };
}
