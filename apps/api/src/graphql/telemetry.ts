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
import type { OperationDefinitionNode } from 'graphql';
import { DEFECT_CODE } from './errors.js';

/*
 * What the server measures of its requests: which kind, how long, and how it
 * went, never whose, what they held or their addresses (ADR 0021). An address
 * may hold a password reset's code or a message's id, so a request is named by
 * the route it took, and an operation by the schema's own field, never by the
 * name its client gave it: anyone could send a new one with every request.
 */

/** The routes worth following; the rest are files, and the host's health checks. */
const TRACED_ROUTES = new Map([
  ['graphql', '/graphql'],
  ['media', '/media/:messageId/:part'],
  ['avatars', '/avatars/:userId/:version'],
  ['giphy', '/giphy/media'],
]);
const METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'OPTIONS']);
/** When the request being answered came, as `performance.now()` had it. */
const ASKED_AT = createContextKey('msgr.asked_at');

/** Follows each request from when it came to when its answer had gone. */
export function traceRequests(): RequestHandler {
  const tracer = trace.getTracer('msgr');
  return (req, res, next) => {
    const route = TRACED_ROUTES.get(
      req.path.split('/')[1]?.toLowerCase() ?? ''
    );
    if (!route) return next();
    const method = METHODS.has(req.method) ? req.method : '_OTHER';
    const span = tracer.startSpan(`${method} ${route}`, {
      kind: SpanKind.SERVER,
      attributes: { 'http.request.method': method, 'http.route': route },
      // Never part of a trace the client says it's in.
      root: true,
    });
    res.once('close', () => {
      span.setAttribute(
        'http.response.status_code',
        // As nginx counts one whose client left before its answer was sent.
        res.writableFinished ? res.statusCode : 499
      );
      if (res.statusCode >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
      span.end();
    });
    context.with(
      trace
        .setSpan(context.active(), span)
        .setValue(ASKED_AT, performance.now()),
      () => next()
    );
  };
}

/**
 * Counts and times every query and mutation by its first root field, and names
 * its request's trace after it: "mutation sendMessage" says more than
 * "POST /graphql". It's timed from when the request came, so what it waited
 * for before it ran counts too: a sleeping database wakes as the session is
 * looked up.
 */
export function measureOperations(): ApolloServerPlugin {
  const meter = metrics.getMeter('msgr');
  const count = meter.createCounter('msgr.operations', {
    description: 'Queries and mutations, by how they went',
  });
  const duration = meter.createHistogram('msgr.operation.duration', {
    description: 'Queries and mutations, from request to answer',
    unit: 's',
  });

  const answered = (operation: string, outcome: string) => {
    count.add(1, { operation, outcome });
    const askedAt = context.active().getValue(ASKED_AT);
    if (typeof askedAt === 'number') {
      duration.record((performance.now() - askedAt) / 1000, { operation });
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
      answered('unknown', DEFECT_CODE);
    },
    async requestDidStart() {
      return {
        async willSendResponse({ operation, response }) {
          const errors =
            response.body.kind === 'single'
              ? response.body.singleResult.errors
              : undefined;
          answered(
            operation ? nameOf(operation) : 'invalid',
            errors?.length
              ? String(errors[0]?.extensions?.['code'] ?? DEFECT_CODE)
              : 'ok'
          );
        },
      };
    },
  };
}

/** "query chat": a valid operation's first root field, whatever it's called or aliased. */
function nameOf({ operation, selectionSet }: OperationDefinitionNode): string {
  const field = selectionSet.selections.find(({ kind }) => kind === 'Field');
  return field?.kind === 'Field'
    ? `${operation} ${field.name.value}`
    : operation;
}

/** What a socket is open for: the live feed, or a line to a call. */
export type SocketKind = 'feed' | 'call';

/** How many sockets of a kind are open right now: apps with the live feed, or people in calls. */
export function measureSockets(kind: SocketKind, open: () => number): void {
  metrics
    .getMeter('msgr')
    .createObservableGauge('msgr.sockets', {
      description: 'Apps with the live feed open, and lines to calls',
    })
    .addCallback((result) => result.observe(open(), { kind }));
}
