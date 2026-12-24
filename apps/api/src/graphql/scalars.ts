import {
  GraphQLError,
  GraphQLID,
  GraphQLScalarType,
  GraphQLString,
  Kind,
} from 'graphql';

/** A NUL, which Postgres can't hold, or half a character, which Prisma can't send it. */
const UNKEEPABLE = /[\0\p{Surrogate}]/u;

/**
 * GraphQL's own scalar, less text the database would fail on: a mistake of
 * the client's, answered as one here rather than thrown as a defect there.
 */
function keepable<T>(scalar: GraphQLScalarType<T>): GraphQLScalarType<T> {
  const { parseValue, parseLiteral, ...rest } = scalar.toConfig();
  const checked = (value: T): T => {
    if (typeof value === 'string' && UNKEEPABLE.test(value)) {
      throw new GraphQLError('Text can’t hold a NUL or half a character');
    }
    return value;
  };
  return new GraphQLScalarType({
    ...rest,
    parseValue: (value) => checked(parseValue(value)),
    parseLiteral: (node, variables) => checked(parseLiteral(node, variables)),
  });
}

/**
 * Every text and id a client sends is one of these. They take the place of
 * GraphQL's own in the whole process, not in our schema alone.
 */
export const keepableText = {
  String: keepable(GraphQLString),
  ID: keepable(GraphQLID),
};

export const DateTime = new GraphQLScalarType<Date, string>({
  name: 'DateTime',
  serialize(value) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      return value.toISOString();
    }
    throw new GraphQLError('DateTime can only serialize a valid Date');
  },
  parseValue: parseIsoDate,
  parseLiteral(ast) {
    if (ast.kind !== Kind.STRING) {
      throw new GraphQLError('DateTime must be an ISO-8601 string');
    }
    return parseIsoDate(ast.value);
  },
});

function parseIsoDate(value: unknown): Date {
  const date = typeof value === 'string' ? new Date(value) : null;
  if (date === null || Number.isNaN(date.getTime())) {
    throw new GraphQLError('DateTime must be an ISO-8601 string');
  }
  return date;
}
