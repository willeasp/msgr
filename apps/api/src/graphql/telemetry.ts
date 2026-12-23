import type { ApolloServerPlugin } from '@apollo/server';
import {
  context,
  createContextKey,
  metrics,
  SpanKind,
  SpanStatusCode,
  trace,
} from '@opentelemetry/api';
import type { RequestHandler } from 'express';
import type { GraphQLSchema, OperationDefinitionNode } from 'graphql';

/*
 * What the server measures of its requests: which kind, how long, and how it
 * went, never whose, what they held or their addresses (ADR 0020). An address
 * may hold a password reset's code or a message's id, so a request is named by
 * the route it took, and an operation by the schema's own field, never by the
 * name its client gave it: anyone could send a new one with every request.
 */

/** The routes worth following inside; the rest are files, which only count. */
const TRACED_ROUTES = new Map([
  ['graphql', '/graphql'],
  ['media', '/media/:messageId/:part'],
  ['avatars', '/avatars/:userId/:version'],
  ['giphy', '/giphy/media'],
]);
const METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'OPTIONS']);
/** When the request being answered came, as `performance.now()` had it. */
const ASKED_AT = createContextKey('msgr.asked_at');

/** Times every request but the health check, which the host asks for all day. */
export function measureRequests(): RequestHandler {
  const tracer = trace.getTracer('msgr');
  const duration = metrics
    .getMeter('msgr')
    .createHistogram('http.server.request.duration', {
      description: 'HTTP requests, by route and status',
      unit: 's',
    });

  return (req, res, next) => {
    const top = req.path.split('/')[1]?.toLowerCase() ?? '';
    if (top === 'healthz') return next();
    const traced = TRACED_ROUTES.get(top);
    const request = {
      'http.request.method': METHODS.has(req.method) ? req.method : '_OTHER',
      'http.route': traced ?? (top === 'assets' ? '/assets/*' : '/*'),
    };
    const span = traced
      ? tracer.startSpan(`${request['http.request.method']} ${traced}`, {
          kind: SpanKind.SERVER,
          attributes: request,
          // Never part of a trace the client says it's in.
          root: true,
        })
      : null;
    const askedAt = performance.now();
    res.once('close', () => {
      const answer = {
        // As nginx counts one whose client left before its answer was sent.
        'http.response.status_code': res.writableFinished
          ? res.statusCode
          : 499,
      };
      duration.record(secondsSince(askedAt), {
        ...request,
        ...answer,
      });
      span?.setAttributes(answer);
      if (res.statusCode >= 500)
        span?.setStatus({ code: SpanStatusCode.ERROR });
      span?.end();
    });
    if (!span) return next();
    context.with(
      trace.setSpan(context.active(), span).setValue(ASKED_AT, askedAt),
      () => next()
    );
  };
}

const secondsSince = (start: number) => (performance.now() - start) / 1000;

/**
 * Counts and times every query and mutation by its first root field, and names
 * its request's trace after it: "mutation sendMessage" says more than
 * "POST /graphql". It's timed from when the request came, so what it waited
 * for before it ran counts too: a sleeping database wakes as the session is
 * looked up.
 */
export function measureOperations(schema: GraphQLSchema): ApolloServerPlugin {
  const meter = metrics.getMeter('msgr');
  const count = meter.createCounter('msgr.operations', {
    description: 'Queries and mutations, by how they went',
  });
  const duration = meter.createHistogram('msgr.operation.duration', {
    description: 'Queries and mutations, from request to answer',
    unit: 's',
  });
  // Seen at zero first, so the first of its kind counts as one: a counter that
  // starts at 1 never went up. With few people, most are the first.
  for (const type of [schema.getQueryType(), schema.getMutationType()]) {
    for (const field of Object.keys(type?.getFields() ?? {})) {
      const operation = `${type?.name.toLowerCase()} ${field}`;
      count.add(0, { operation, outcome: OK });
      count.add(0, { operation, outcome: DEFECT_CODE });
    }
  }
  count.add(0, { operation: UNKNOWN, outcome: DEFECT_CODE });

  const answered = (operation: string, outcome: string) => {
    count.add(1, { operation, outcome });
    const askedAt = context.active().getValue(ASKED_AT);
    if (typeof askedAt === 'number') {
      duration.record(secondsSince(askedAt), { operation });
    }
    const span = trace.getActiveSpan();
    span?.updateName(operation);
    span?.setAttribute('outcome', outcome);
    if (outcome === DEFECT_CODE) {
      span?.setStatus({ code: SpanStatusCode.ERROR });
    }
  };

  return {
    // Whose it is couldn't be looked up, as when the database is down.
    async contextCreationDidFail() {
      answered(UNKNOWN, DEFECT_CODE);
    },
    async requestDidStart() {
      return {
        async willSendResponse({ operation: asked, response }) {
          const operation = asked ? nameOf(asked) : 'invalid';
          const errors =
            response.body.kind === 'single'
              ? response.body.singleResult.errors
              : undefined;
          const outcome = errors?.length
            ? String(errors[0]?.extensions?.['code'] ?? DEFECT_CODE)
            : OK;
          answered(operation, outcome);
        },
      };
    },
  };
}

const OK = 'ok';
const DEFECT_CODE = 'INTERNAL_SERVER_ERROR';
/** An operation that failed before it was read. */
const UNKNOWN = 'unknown';

/** "query chat": a valid operation's first root field, whatever it's called or aliased. */
function nameOf({ operation, selectionSet }: OperationDefinitionNode): string {
  const field = selectionSet.selections.find(({ kind }) => kind === 'Field');
  return field?.kind === 'Field'
    ? `${operation} ${field.name.value}`
    : operation;
}

/** How many apps have the live feed open right now. */
export function measureSockets(open: () => number): void {
  metrics
    .getMeter('msgr')
    .createObservableGauge('msgr.sockets', {
      description: 'Apps with the live feed open',
    })
    .addCallback((result) => result.observe(open()));
}
