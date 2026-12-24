import { err, ok, type Result } from './domain/result.js';
import { Email } from './domain/user.js';

export interface Config {
  readonly port: number;
  /**
   * The one browser origin allowed to call the API with credentials, over
   * HTTP and WebSocket: in production, the address people open the app at.
   */
  readonly corsOrigin: string;
  readonly jwtSecret: string;
  readonly sessionTtlSeconds: number;
  readonly secureCookies: boolean;
  /** The built frontend, served from the API's own address; `null` serves only the API. */
  readonly staticDir: string | null;
  /** Web Push's VAPID keys, and who signs with them; null turns push off. */
  readonly push: {
    readonly publicKey: string;
    readonly privateKey: string;
    readonly subject: string;
  } | null;
  /**
   * How sign-in codes are emailed: Resend's key, who they come from and its
   * API. Null, only in development, prints them instead.
   */
  readonly mail: {
    readonly apiKey: string;
    readonly from: string;
    readonly api: string;
  } | null;
  /** Whoever may see the admin page and make sign-in links: `ADMIN_EMAILS`, comma-separated. */
  readonly admins: readonly Email[];
  /** The database plan's allowance in bytes, from `STORAGE_LIMIT_MB`; null when unset. */
  readonly storageLimit: number | null;
  /** GIPHY's API key, from `GIPHY_API_KEY`; null turns GIFs off. */
  readonly giphyKey: string | null;
  /** Where callers learn their own addresses, from `STUN_URL`; null for nowhere: then only those on one network reach each other directly. */
  readonly stunUrl: string | null;
  /**
   * Where metrics, traces and logs go (ADR 0022), from OpenTelemetry's own
   * `OTEL_EXPORTER_OTLP_ENDPOINT` and `OTEL_EXPORTER_OTLP_HEADERS`; null keeps
   * them to this process.
   */
  readonly telemetry: {
    /** The address each signal's own path (`/v1/traces`, …) goes after. */
    readonly endpoint: string;
    /** What lets us in there, such as `Authorization`. */
    readonly headers: Readonly<Record<string, string>>;
    /** The release running, as its commit; null when the host doesn't say. */
    readonly version: string | null;
  } | null;
}

const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const MIN_SECRET_LENGTH = 32;
const DEVELOPMENT_SECRET = 'msgr-development-only-secret-0123456789';
// Development's own push keys, like its JWT secret: useless anywhere else.
const DEVELOPMENT_VAPID = {
  publicKey:
    'BHdgRT9dGCZv-REtiHJtRv-vcQMexFE3rhRYq5_8EIqBR2zDLtUJ2SVOz2LBEq8Lone3iCmqO_W-uHT5C6eDLJ8',
  privateKey: 'Sy7TpkdTQnDIi_pqCnRTZegtIR265nJb2gFLqGF16kw',
};
// Cloudflare's, free and open to anyone. It hears an address and says it back.
const PUBLIC_STUN = 'stun:stun.cloudflare.com:3478';
const VAPID_PUBLIC = /^[A-Za-z0-9_-]{87}$/;
const VAPID_PRIVATE = /^[A-Za-z0-9_-]{43}$/;

/** Reads the environment once, at boot. Every problem is reported, not just the first. */
export function parseConfig(
  env: Readonly<Record<string, string | undefined>>
): Result<Config, string[]> {
  const production = env['NODE_ENV'] === 'production';
  const problems: string[] = [];

  const port = Number(env['PORT'] ?? 4000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    problems.push('PORT must be an integer from 0 to 65535');
  }

  const jwtSecret = env['JWT_SECRET'] ?? (production ? '' : DEVELOPMENT_SECRET);
  if (jwtSecret.length < MIN_SECRET_LENGTH) {
    problems.push(
      `JWT_SECRET must be at least ${MIN_SECRET_LENGTH} characters` +
        (production ? ' and is required in production' : '')
    );
  }

  // Render tells each web service its own public address.
  const corsOrigin =
    env['CORS_ORIGIN'] ??
    env['RENDER_EXTERNAL_URL'] ??
    (production ? '' : 'http://localhost:4200');
  if (!corsOrigin) {
    problems.push(
      'CORS_ORIGIN, the address people open the app at, is required in production'
    );
  }

  const publicKey =
    env['VAPID_PUBLIC_KEY'] ?? (production ? '' : DEVELOPMENT_VAPID.publicKey);
  const privateKey =
    env['VAPID_PRIVATE_KEY'] ??
    (production ? '' : DEVELOPMENT_VAPID.privateKey);
  if (!publicKey !== !privateKey) {
    problems.push(
      'VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY go together: set both, or neither to turn push off'
    );
  } else if (
    publicKey &&
    !(VAPID_PUBLIC.test(publicKey) && VAPID_PRIVATE.test(privateKey))
  ) {
    problems.push(
      'VAPID keys must be base64url, as `npx web-push generate-vapid-keys` prints them'
    );
  }

  const mailKey = env['RESEND_API_KEY']?.trim() ?? '';
  const from = Email.parse(env['MAIL_FROM'] ?? '');
  if (production || mailKey) {
    // Without mail nobody could sign in, so better not to start.
    if (!/^re_\S+$/.test(mailKey)) {
      problems.push(
        'RESEND_API_KEY, which starts with "re_", is required in production, to email people the codes they sign in with'
      );
    }
    if (!from.ok) {
      problems.push(
        'MAIL_FROM must be the address codes come from, at a domain Resend has verified: msgr@example.com'
      );
    }
  }
  const mailApi = env['RESEND_BASE_URL'] || 'https://api.resend.com';
  if (!URL.canParse(mailApi)) {
    problems.push(
      'RESEND_BASE_URL must be the address of an API like Resend’s'
    );
  }

  const admins: Email[] = [];
  for (const raw of (env['ADMIN_EMAILS'] ?? '').split(',')) {
    if (!raw.trim()) continue;
    const email = Email.parse(raw);
    if (email.ok) admins.push(email.value);
    else
      problems.push(`ADMIN_EMAILS has "${raw.trim()}", which is not an email`);
  }

  const limitMb = env['STORAGE_LIMIT_MB']
    ? Number(env['STORAGE_LIMIT_MB'])
    : null;
  if (limitMb !== null && !(limitMb > 0 && Number.isFinite(limitMb))) {
    problems.push('STORAGE_LIMIT_MB must be a positive number of megabytes');
  }

  const giphyKey = env['GIPHY_API_KEY']?.trim() || null;
  if (giphyKey !== null && !/^[A-Za-z0-9]{1,128}$/.test(giphyKey)) {
    problems.push(
      'GIPHY_API_KEY must be the key GIPHY’s dashboard shows: letters and digits'
    );
  }

  // Set but empty is a choice: tell no one else that there's a call.
  const stunUrl = (env['STUN_URL'] ?? PUBLIC_STUN).trim() || null;
  if (stunUrl !== null && !/^stuns?:[A-Za-z0-9.-]+(:\d{1,5})?$/.test(stunUrl)) {
    problems.push(
      'STUN_URL must look like stun:stun.example.com:3478, or be empty for none'
    );
  }
  const telemetry = parseTelemetry(env, problems);

  if (problems.length > 0) return err(problems);
  return ok({
    port,
    corsOrigin,
    jwtSecret,
    sessionTtlSeconds: SESSION_TTL_SECONDS,
    secureCookies: production,
    staticDir: env['STATIC_DIR'] || null,
    push:
      publicKey && privateKey
        ? {
            publicKey,
            privateKey,
            // How push services reach whoever runs this: an https address or
            // a mailto:. They refuse http ones, like development's.
            subject: corsOrigin.startsWith('https://')
              ? corsOrigin
              : 'mailto:msgr@localhost',
          }
        : null,
    mail:
      mailKey && from.ok
        ? { apiKey: mailKey, from: `Msgr <${from.value}>`, api: mailApi }
        : null,
    admins,
    storageLimit: limitMb === null ? null : Math.round(limitMb * 1024 * 1024),
    giphyKey,
    stunUrl,
    telemetry,
  });
}

/** Never repeats a header in a problem: it holds the token. */
function parseTelemetry(
  env: Readonly<Record<string, string | undefined>>,
  problems: string[]
): Config['telemetry'] {
  const endpoint = env['OTEL_EXPORTER_OTLP_ENDPOINT']?.trim() ?? '';
  const rawHeaders = env['OTEL_EXPORTER_OTLP_HEADERS']?.trim() ?? '';
  if (!endpoint) {
    if (rawHeaders) {
      problems.push(
        'OTEL_EXPORTER_OTLP_HEADERS needs OTEL_EXPORTER_OTLP_ENDPOINT: set both, or neither to turn telemetry off'
      );
    }
    return null;
  }
  // Its token travels with every export, so never in the clear, except to a
  // Grafana on this very machine.
  const url = URL.canParse(endpoint) ? new URL(endpoint) : null;
  if (
    url?.protocol !== 'https:' &&
    !(url?.protocol === 'http:' && LOOPBACK.has(url.hostname))
  ) {
    problems.push(
      'OTEL_EXPORTER_OTLP_ENDPOINT must be an https address, such as https://otlp-gateway-prod-eu-west-2.grafana.net/otlp'
    );
  }
  // `Authorization=Basic%20abc==`, comma-separated, as Grafana Cloud shows it.
  const headers: Record<string, string> = {};
  for (const pair of rawHeaders.split(',')) {
    if (!pair.trim()) continue;
    const [first = '', ...rest] = pair.split('=');
    const name = decoded(first);
    const value = decoded(rest.join('='));
    if (!/^[A-Za-z0-9-]+$/.test(name) || !/^[\x20-\x7e]+$/.test(value)) {
      problems.push(
        'OTEL_EXPORTER_OTLP_HEADERS must be name=value pairs, comma-separated, as Grafana Cloud shows them'
      );
      break;
    }
    headers[name] = value;
  }
  return {
    endpoint: endpoint.replace(/\/+$/, ''),
    headers,
    version: env['RENDER_GIT_COMMIT']?.slice(0, 7) || null,
  };
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Percent-decoded and trimmed; empty when it can't be, for the check after it. */
const decoded = (text: string): string => {
  try {
    return decodeURIComponent(text).trim();
  } catch {
    return '';
  }
};
