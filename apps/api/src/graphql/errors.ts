import type { ErrorRequestHandler } from 'express';
import { GraphQLError, Kind, type GraphQLFormattedError } from 'graphql';
import type { DomainError } from '../domain/errors.js';
import type { Result } from '../domain/result.js';

/** The one place domain errors become wire errors. */
export function toGraphQLError(error: DomainError): GraphQLError {
  switch (error.type) {
    case 'InvalidCredentials':
      return new GraphQLError('Invalid email or password', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    case 'InvalidInput':
      return new GraphQLError(error.reason, {
        extensions: { code: 'BAD_USER_INPUT', field: error.field },
      });
    case 'NotFound':
      return new GraphQLError(`${error.entity} not found`, {
        extensions: { code: 'NOT_FOUND' },
      });
    case 'TooManyAttempts':
      return new GraphQLError(
        'Too many attempts. Wait a few minutes and try again.',
        { extensions: { code: 'TOO_MANY_REQUESTS' } }
      );
    case 'Unavailable':
      return new GraphQLError(
        error.busy
          ? `${error.service} has had all the searches it allows this hour. Try again later.`
          : `${error.service} can’t be reached just now. Try again in a while.`,
        { extensions: { code: 'SERVICE_UNAVAILABLE' } }
      );
  }
}

export function unwrap<T>(result: Result<T, DomainError>): T {
  if (result.ok) return result.value;
  throw toGraphQLError(result.error);
}

export const unauthenticated = () =>
  new GraphQLError('You must be signed in', {
    extensions: { code: 'UNAUTHENTICATED' },
  });

/**
 * What a client hears of a defect (a dropped database connection, a broken
 * invariant): that something went wrong, never the defect's own words, which
 * may name hosts or data. They're logged here instead. Domain errors and
 * GraphQL's own (syntax, validation) carry a code and pass as they are.
 */
export const DEFECT = 'Something went wrong';
export const DEFECT_CODE = 'INTERNAL_SERVER_ERROR';

/** Apollo's formatError, for queries and mutations over HTTP. */
export function maskDefects(
  formatted: GraphQLFormattedError,
  error: unknown
): GraphQLFormattedError {
  if (formatted.extensions?.['code'] !== DEFECT_CODE) return formatted;
  if (isClients(error)) return { ...formatted, extensions: MISTAKE };
  console.error(rootOf(error));
  return {
    message: DEFECT,
    path: formatted.path,
    extensions: { code: DEFECT_CODE },
  };
}

/** The same for subscriptions' events over the socket, whose errors carry no code yet. */
export function maskDefect(error: GraphQLError): GraphQLError {
  if (error.extensions['code'] !== undefined) return error;
  if (isClients(error)) {
    return new GraphQLError(error.message, {
      nodes: error.nodes,
      extensions: MISTAKE,
    });
  }
  console.error(rootOf(error));
  return new GraphQLError(DEFECT, {
    path: error.path,
    extensions: { code: DEFECT_CODE },
  });
}

const MISTAKE = { code: 'BAD_USER_INPUT' };

/** What went wrong at bottom: GraphQL wraps an error in ones that say where it was. */
const rootOf = (error: unknown): unknown =>
  error instanceof GraphQLError && error.originalError
    ? rootOf(error.originalError)
    : error;

/**
 * Whether GraphQL couldn't take a variable or an argument, which it points at,
 * where a defect of ours is at a field. That's the client's mistake, answered
 * as it is and never logged: its words quote what the client sent, a password
 * as soon as anything.
 */
const isClients = (error: unknown): boolean =>
  error instanceof GraphQLError &&
  ((error.nodes?.[0] !== undefined && error.nodes[0].kind !== Kind.FIELD) ||
    isClients(error.originalError));

/**
 * The same for whatever fails outside an operation. What the client got wrong
 * (a body too long, cut short or not JSON, a file that isn't there) is
 * answered with its status and not logged: it's no defect of ours.
 */
export const answerFailure: ErrorRequestHandler = (error, _req, res, _next) => {
  const status = clientErrorStatus(error);
  if (status === null) console.error(error);
  // Too late to say so: cut the answer short, or it would pass as whole.
  if (res.headersSent) res.destroy();
  else {
    res
      .set('Cache-Control', 'no-store')
      .status(status ?? 500)
      .end();
  }
};

/** The 4xx status of what a client got wrong (Express's and body-parser's errors say), if it is that. */
function clientErrorStatus(error: unknown): number | null {
  const status =
    typeof error === 'object' && error !== null && 'status' in error
      ? error.status
      : null;
  return typeof status === 'number' && status >= 400 && status < 500
    ? status
    : null;
}
