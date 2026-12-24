import { describe, expect, it } from 'vitest';
import { parseConfig } from './config.js';

const production = {
  NODE_ENV: 'production',
  JWT_SECRET: 's'.repeat(32),
  CORS_ORIGIN: 'https://msgr.example',
  RESEND_API_KEY: 're_123_abc',
  MAIL_FROM: 'msgr@msgr.example',
};

describe('parseConfig', () => {
  it('runs locally with no configuration at all', () => {
    expect(parseConfig({})).toMatchObject({
      ok: true,
      value: {
        port: 4000,
        corsOrigin: 'http://localhost:4200',
        secureCookies: false,
      },
    });
  });

  it('refuses to start in production without a real JWT secret, its public address or a way to send mail', () => {
    expect(parseConfig({ NODE_ENV: 'production' })).toEqual({
      ok: false,
      error: [
        'JWT_SECRET must be at least 32 characters and is required in production',
        'CORS_ORIGIN, the address people open the app at, is required in production',
        expect.stringContaining('RESEND_API_KEY'),
        expect.stringContaining('MAIL_FROM'),
      ],
    });
  });

  it('uses secure cookies in production', () => {
    expect(parseConfig(production)).toMatchObject({
      ok: true,
      value: { secureCookies: true, corsOrigin: 'https://msgr.example' },
    });
  });

  it('on Render, defaults to the public address Render gives the service', () => {
    expect(
      parseConfig({
        ...production,
        CORS_ORIGIN: undefined,
        RENDER_EXTERNAL_URL: 'https://msgr-xyz.onrender.com',
      })
    ).toMatchObject({
      ok: true,
      value: { corsOrigin: 'https://msgr-xyz.onrender.com' },
    });
  });

  it('prints mail in development, and sends it given a key', () => {
    expect(parseConfig({})).toMatchObject({ value: { mail: null } });
    expect(
      parseConfig({ RESEND_API_KEY: 're_1', MAIL_FROM: 'msgr@msgr.example' })
    ).toMatchObject({
      value: {
        mail: {
          apiKey: 're_1',
          from: 'Msgr <msgr@msgr.example>',
          api: 'https://api.resend.com',
        },
      },
    });
    expect(parseConfig({ RESEND_API_KEY: 're_1' })).toMatchObject({
      ok: false,
    });
  });

  it.each(['msgr', 'Msgr <msgr@msgr.example>'])(
    'refuses %j as the address mail comes from',
    (MAIL_FROM) => {
      expect(parseConfig({ ...production, MAIL_FROM })).toEqual({
        ok: false,
        error: [expect.stringContaining('MAIL_FROM')],
      });
    }
  );

  it('keeps people signed in for 30 days', () => {
    expect(parseConfig({})).toMatchObject({
      ok: true,
      value: { sessionTtlSeconds: 30 * 24 * 60 * 60 },
    });
  });

  it('serves the built app only when STATIC_DIR is set', () => {
    expect(parseConfig({})).toMatchObject({ value: { staticDir: null } });
    expect(parseConfig({ STATIC_DIR: '/app/public' })).toMatchObject({
      value: { staticDir: '/app/public' },
    });
  });

  it('pushes with the development keys locally, signed with a mailto: since push services refuse http addresses', () => {
    const config = parseConfig({});
    expect(config.ok && config.value.push).toMatchObject({
      publicKey: expect.stringMatching(/^B[A-Za-z0-9_-]{86}$/),
      subject: 'mailto:msgr@localhost',
    });
  });

  it('runs with push off in production until both VAPID keys are set', () => {
    expect(parseConfig(production)).toMatchObject({
      ok: true,
      value: { push: null },
    });
    expect(
      parseConfig({
        ...production,
        VAPID_PUBLIC_KEY: `B${'a'.repeat(86)}`,
        VAPID_PRIVATE_KEY: 'p'.repeat(43),
      })
    ).toMatchObject({
      ok: true,
      value: {
        push: {
          publicKey: `B${'a'.repeat(86)}`,
          privateKey: 'p'.repeat(43),
          subject: 'https://msgr.example',
        },
      },
    });
  });

  it('refuses one VAPID key without the other, or keys that are not base64url', () => {
    expect(
      parseConfig({ ...production, VAPID_PUBLIC_KEY: `B${'a'.repeat(86)}` })
    ).toEqual({
      ok: false,
      error: [
        'VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY go together: set both, or neither to turn push off',
      ],
    });
    expect(
      parseConfig({
        ...production,
        VAPID_PUBLIC_KEY: 'not a key',
        VAPID_PRIVATE_KEY: 'p'.repeat(43),
      })
    ).toEqual({
      ok: false,
      error: [
        'VAPID keys must be base64url, as `npx web-push generate-vapid-keys` prints them',
      ],
    });
  });

  it('reports every problem at once', () => {
    expect(parseConfig({ PORT: 'eighty', JWT_SECRET: 'short' })).toMatchObject({
      ok: false,
      error: [
        expect.stringContaining('PORT'),
        expect.stringContaining('JWT_SECRET'),
      ],
    });
  });

  it('lets the people in ADMIN_EMAILS see the admin page, and nobody by default', () => {
    expect(parseConfig({})).toMatchObject({ value: { admins: [] } });
    expect(
      parseConfig({ ADMIN_EMAILS: ' Ada@Example.com, grace@example.com,' })
    ).toMatchObject({
      value: { admins: ['ada@example.com', 'grace@example.com'] },
    });
    expect(parseConfig({ ADMIN_EMAILS: 'ada' })).toEqual({
      ok: false,
      error: ['ADMIN_EMAILS has "ada", which is not an email'],
    });
  });

  it("takes the database plan's allowance in megabytes, when there is one", () => {
    expect(parseConfig({})).toMatchObject({ value: { storageLimit: null } });
    expect(parseConfig({ STORAGE_LIMIT_MB: '512' })).toMatchObject({
      value: { storageLimit: 512 * 1024 * 1024 },
    });
    expect(parseConfig({ STORAGE_LIMIT_MB: 'lots' })).toEqual({
      ok: false,
      error: ['STORAGE_LIMIT_MB must be a positive number of megabytes'],
    });
  });

  it("turns GIFs on with GIPHY's key, and off without one", () => {
    expect(parseConfig({})).toMatchObject({ value: { giphyKey: null } });
    expect(parseConfig({ GIPHY_API_KEY: '  ' })).toMatchObject({
      value: { giphyKey: null },
    });
    expect(parseConfig({ GIPHY_API_KEY: ' AbC123xyz ' })).toMatchObject({
      value: { giphyKey: 'AbC123xyz' },
    });
    // Never pasted into an address with anything after it.
    expect(parseConfig({ GIPHY_API_KEY: 'abc&rating=r' })).toEqual({
      ok: false,
      error: [
        'GIPHY_API_KEY must be the key GIPHY’s dashboard shows: letters and digits',
      ],
    });
  });
  it('asks a public STUN server for addresses unless told another, or none', () => {
    expect(parseConfig({})).toMatchObject({
      value: { stunUrl: 'stun:stun.cloudflare.com:3478' },
    });
    expect(parseConfig({ STUN_URL: 'stun:stun.example.com' })).toMatchObject({
      value: { stunUrl: 'stun:stun.example.com' },
    });
    expect(parseConfig({ STUN_URL: '' })).toMatchObject({
      value: { stunUrl: null },
    });
    expect(parseConfig({ STUN_URL: 'https://stun.example.com' })).toEqual({
      ok: false,
      error: [
        'STUN_URL must look like stun:stun.example.com:3478, or be empty for none',
      ],
    });
  });

  describe('telemetry', () => {
    const endpoint = 'https://otlp-gateway-prod-eu-west-2.grafana.net/otlp';
    const telemetryOf = (env: Record<string, string>) => {
      const config = parseConfig(env);
      return config.ok ? config.value.telemetry : config.error;
    };

    it('is off until it has somewhere to go', () => {
      expect(telemetryOf({})).toBeNull();
      expect(
        telemetryOf({
          OTEL_EXPORTER_OTLP_ENDPOINT: ' ',
          OTEL_EXPORTER_OTLP_HEADERS: '',
        })
      ).toBeNull();
    });

    it('reads what Grafana Cloud shows, its space written either way', () => {
      for (const space of ['%20', ' ']) {
        expect(
          telemetryOf({
            OTEL_EXPORTER_OTLP_ENDPOINT: `${endpoint}/`,
            OTEL_EXPORTER_OTLP_HEADERS: `Authorization=Basic${space}MTIzOmdsYw==, X-Other=1`,
            RENDER_GIT_COMMIT: '4407b97c0ffee',
          })
        ).toEqual({
          endpoint,
          headers: { Authorization: 'Basic MTIzOmdsYw==', 'X-Other': '1' },
          version: '4407b97',
        });
      }
    });

    it('sends its token only over https, or to this machine', () => {
      expect(
        telemetryOf({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318' })
      ).toEqual({
        endpoint: 'http://localhost:4318',
        headers: {},
        version: null,
      });
      for (const elsewhere of ['http://grafana.example/otlp', 'grafana']) {
        expect(telemetryOf({ OTEL_EXPORTER_OTLP_ENDPOINT: elsewhere })).toEqual(
          [
            'OTEL_EXPORTER_OTLP_ENDPOINT must be an https address, such as https://otlp-gateway-prod-eu-west-2.grafana.net/otlp',
          ]
        );
      }
    });

    it('says what is wrong with the headers without repeating them', () => {
      for (const headers of [
        'glc_secret',
        'Authorization=%zz',
        '=glc_secret',
      ]) {
        expect(
          telemetryOf({
            OTEL_EXPORTER_OTLP_ENDPOINT: endpoint,
            OTEL_EXPORTER_OTLP_HEADERS: headers,
          })
        ).toEqual([
          'OTEL_EXPORTER_OTLP_HEADERS must be name=value pairs, comma-separated, as Grafana Cloud shows them',
        ]);
      }
      expect(
        telemetryOf({ OTEL_EXPORTER_OTLP_HEADERS: 'Authorization=glc_secret' })
      ).toEqual([
        'OTEL_EXPORTER_OTLP_HEADERS needs OTEL_EXPORTER_OTLP_ENDPOINT: set both, or neither to turn telemetry off',
      ]);
    });
  });
});
