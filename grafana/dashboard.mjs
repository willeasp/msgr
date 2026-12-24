/*
 * The dashboard, made for a phone: Grafana stacks these panels in one column
 * there, so they come in the order they're worth reading. What each number
 * means is in apps/api/src/graphql/telemetry.ts and
 * apps/api/src/infrastructure/{telemetry,traced}.ts.
 */
import {
  counted,
  MEMORY_LIMIT,
  memoryUsed,
  OPERATION,
  ours,
  quickest,
  TOO_MUCH,
} from './queries.mjs';

const MINUTE = '1m'; // How often Msgr sends its metrics.
const CPU_LIMIT = 0.1; // Of one CPU: what Render's free instance has.
const MAILS_A_DAY = 100; // What Resend sends for nothing.

const BLUE = '#338ced';
const ORANGE = '#e76624';
const AQUA = '#00a888';
const YELLOW = '#d28e05';
const MAGENTA = '#e24d8b';
const GREEN = '#0aac23';
const VIOLET = '#9887ef';
const WARNING = '#fbb315';
const CRITICAL = '#dc3c3d';

const PORT_CALLS = 'msgr_port_duration_seconds';
const operations = (labels) => ours('msgr_operations_total', labels);
const calls = (outcome) => ours('msgr_calls_total', `,outcome="${outcome}"`);
/** What was handed to a port and got where it should, or didn't. */
const delivered = (port) =>
  ours(`${PORT_CALLS}_count`, `,port="${port}",error_type=""`);
const undelivered = (port) =>
  ours(`${PORT_CALLS}_count`, `,port="${port}",error_type!=""`);
/** Over the whole time shown. */
const total = (series, by) => counted(series, { window: '$__range', by });
/** None at all has no series to count. */
const totalOrNone = (series) => `${total(series)} or vector(0)`;
const mailsToday = `(${counted(delivered('mail'), {
  window: '24h',
})} or vector(0)) / ${MAILS_A_DAY}`;

/** Long enough that a minute's sample is always in it. */
const eachMoment = { window: '$__rate_interval' };
/** The ports to the outside, as main.ts names them. */
const WAITED_FOR = [
  ['Database', 'db[.].*', BLUE],
  ['Push services', 'push', ORANGE],
  ['GIPHY', 'giphy', AQUA],
  ['Linked sites', 'links', YELLOW],
  ['Password hashing', 'passwords', MAGENTA],
  ['Storage report', 'storage', GREEN],
  ['Mail', 'mail', VIOLET],
];

const steps = (...pairs) => ({
  mode: 'absolute',
  steps: pairs.map(([value, color]) => ({ value, color })),
});
/** What sets one series or column apart: `{ unit: 's', 'custom.width': 70 }`. */
const override = (name, properties) => ({
  matcher: { id: 'byName', options: name },
  properties: Object.entries(properties).map(([id, value]) => ({ id, value })),
});

/** @param {{prometheus: string, loki: string, tempo: string}} sources The data sources' uids. */
export function dashboard({ prometheus, loki, tempo }) {
  const metrics = { type: 'prometheus', uid: prometheus };
  const now = (expr, legendFormat) => ({
    expr,
    legendFormat,
    interval: MINUTE,
    instant: true,
    range: false,
  });

  /** Big numbers side by side, each with its own unit and colours. */
  const numbers = (title, description, targets, overrides) => ({
    type: 'stat',
    title,
    description,
    datasource: metrics,
    targets,
    options: {
      reduceOptions: { calcs: ['lastNotNull'] },
      textMode: 'value_and_name',
      colorMode: 'value',
      graphMode: 'none',
      justifyMode: 'center',
    },
    fieldConfig: {
      defaults: {
        color: { mode: 'thresholds' },
        thresholds: steps([null, 'text']),
        noValue: '–',
        decimals: 0,
      },
      overrides: overrides.map((one) => override(...one)),
    },
  });

  /** One line for each `[name, what to ask, colour]`. */
  const lines = (title, description, series, { unit, limit, max }) => ({
    type: 'timeseries',
    title,
    description,
    datasource: metrics,
    targets: series.map(([legendFormat, expr]) => ({
      expr,
      legendFormat,
      interval: MINUTE,
    })),
    options: {
      legend: {
        showLegend: series.length > 1,
        displayMode: 'list',
        placement: 'bottom',
      },
      tooltip: { mode: 'multi', sort: 'desc' },
    },
    fieldConfig: {
      defaults: {
        unit,
        min: 0,
        max,
        custom: {
          lineWidth: 2,
          fillOpacity: 0,
          // Few people, so few points: each one shows, joined over short gaps.
          showPoints: 'auto',
          pointSize: 6,
          spanNulls: 10 * 60 * 1000,
          thresholdsStyle: { mode: limit ? 'dashed' : 'off' },
        },
        ...(limit && {
          thresholds: steps([null, 'transparent'], [limit, CRITICAL]),
        }),
      },
      overrides: series.map(([name, , fixedColor]) =>
        override(name, { color: { mode: 'fixed', fixedColor } })
      ),
    },
  });

  const panels = [
    [
      6,
      24,
      numbers(
        'Right now',
        'Asleep is normal after 15 minutes without visitors.',
        [
          now(
            `count(${ours('process_uptime_seconds')}) or vector(0)`,
            'Server'
          ),
          now(`sum(${ours('msgr_sockets', ',kind="feed"')})`, 'Apps open'),
          now(`sum(${ours('msgr_sockets', ',kind="call"')})`, 'In calls'),
          now(memoryUsed, 'Memory'),
          now(`max(${ours('process_uptime_seconds')})`, 'Up for'),
        ],
        [
          [
            'Server',
            {
              mappings: [
                {
                  type: 'range',
                  options: {
                    from: 1,
                    to: 99,
                    result: { text: 'Awake', color: GREEN },
                  },
                },
                { type: 'value', options: { 0: { text: 'Asleep' } } },
              ],
            },
          ],
          [
            'Memory',
            {
              unit: 'percentunit',
              thresholds: steps(
                [null, 'text'],
                [0.75, WARNING],
                [TOO_MUCH.memory, CRITICAL]
              ),
            },
          ],
          ['Up for', { unit: 's' }],
        ]
      ),
    ],
    [
      4,
      24,
      numbers(
        'In the time shown',
        '“Went wrong” is our fault, not a wrong password or a page that isn’t there. The slowest twentieth took at least “Slow”.',
        [
          now(
            totalOrNone(
              operations(',operation="mutation sendMessage",outcome="ok"')
            ),
            'Messages'
          ),
          now(totalOrNone(operations('')), 'Requests'),
          now(
            totalOrNone(operations(',outcome="INTERNAL_SERVER_ERROR"')),
            'Went wrong'
          ),
          now(quickest(0.95, OPERATION, { window: '$__range' }), 'Slow'),
        ],
        [
          ['Went wrong', { thresholds: steps([null, 'text'], [1, CRITICAL]) }],
          [
            'Slow',
            {
              unit: 's',
              decimals: 2,
              thresholds: steps(
                [null, 'text'],
                [1, WARNING],
                [TOO_MUCH.seconds, CRITICAL]
              ),
            },
          ],
        ]
      ),
    ],
    [
      6,
      12,
      numbers(
        'Calls',
        'Counted once they’re over. “Interrupted” ones ended because the server stopped, as it does for a deploy. A line is lost when a phone changes network or falls asleep, and is usually back in seconds. “Carried” is what the server passed on for pages that couldn’t reach each other directly, or hadn’t yet.',
        [
          now(totalOrNone(calls('answered')), 'Answered'),
          now(totalOrNone(calls('missed')), 'Missed'),
          now(totalOrNone(ours('msgr_call_time_seconds_total')), 'Talked'),
          now(totalOrNone(calls('interrupted')), 'Interrupted'),
          now(
            totalOrNone(ours('msgr_call_lines_total', ',outcome="lost"')),
            'Lines lost'
          ),
          now(totalOrNone(ours('msgr_call_relayed_bytes_total')), 'Carried'),
        ],
        [
          ['Talked', { unit: 's' }],
          ['Interrupted', { thresholds: steps([null, 'text'], [1, WARNING]) }],
          ['Carried', { unit: 'bytes' }],
        ]
      ),
    ],
    [
      6,
      12,
      numbers(
        'Mail and notifications',
        `Codes and invites; when the day’s ${MAILS_A_DAY} mails are used up, nobody new can sign in until the next. A notification mostly goes undelivered because its browser is gone, which is then forgotten.`,
        [
          now(totalOrNone(delivered('mail')), 'Mails'),
          now(totalOrNone(undelivered('mail')), 'Not sent'),
          now(mailsToday, 'Of a day’s mail'),
          now(totalOrNone(delivered('push')), 'Notifications'),
          now(totalOrNone(undelivered('push')), 'Not delivered'),
        ],
        [
          ['Not sent', { thresholds: steps([null, 'text'], [1, CRITICAL]) }],
          [
            'Of a day’s mail',
            {
              unit: 'percentunit',
              thresholds: steps(
                [null, 'text'],
                [0.75, WARNING],
                [0.95, CRITICAL]
              ),
            },
          ],
        ]
      ),
    ],
    [
      8,
      12,
      lines(
        'How long an answer takes',
        'Queries and mutations, from request to answer.',
        [
          ['Usually', quickest(0.5, OPERATION, eachMoment), BLUE],
          ['Slow (95%)', quickest(0.95, OPERATION, eachMoment), ORANGE],
        ],
        { unit: 's' }
      ),
    ],
    [
      8,
      12,
      lines(
        'What it waits for',
        'The slowest twentieth of calls to each.',
        WAITED_FOR.map(([name, port, colour]) => [
          name,
          quickest(0.95, PORT_CALLS, {
            ...eachMoment,
            labels: `,port=~"${port}"`,
          }),
          colour,
        ]),
        { unit: 's' }
      ),
    ],
    [
      9,
      24,
      {
        type: 'table',
        title: 'What people do',
        description:
          'Pictures, movies and sounds aren’t timed: that’s up to the phone they go to.',
        datasource: metrics,
        targets: [
          now(`(${total(operations(''), ['operation'])}) > 0`, ''),
          now(
            quickest(0.95, OPERATION, {
              window: '$__range',
              by: ['operation'],
            }),
            ''
          ),
        ].map((target) => ({ ...target, format: 'table' })),
        transformations: [
          {
            id: 'joinByField',
            options: { byField: 'operation', mode: 'outer' },
          },
          {
            id: 'organize',
            options: {
              excludeByName: { 'Time 1': true, 'Time 2': true, Time: true },
              renameByName: {
                operation: 'Operation',
                'Value #A': 'Times',
                'Value #B': 'Slow (95%)',
              },
            },
          },
        ],
        options: { sortBy: [{ displayName: 'Times', desc: true }] },
        fieldConfig: {
          defaults: {},
          overrides: [
            override('Times', { 'custom.width': 65 }),
            override('Slow (95%)', {
              unit: 's',
              decimals: 2,
              'custom.width': 90,
            }),
          ],
        },
      },
    ],
    [
      10,
      24,
      {
        type: 'logs',
        title: 'What it said',
        description: 'Errors and warnings first need a look; the rest is news.',
        datasource: { type: 'loki', uid: loki },
        targets: [{ expr: '{service_name="msgr"}' }],
        options: {
          sortOrder: 'Descending',
          showTime: true,
          wrapLogMessage: true,
          enableLogDetails: true,
          // Just what it said; tap a line for its stack and its trace.
          displayedFields: ['___LOG_LINE_BODY___'],
        },
      },
    ],
    [
      10,
      24,
      {
        type: 'table',
        title: 'Slow or failed requests',
        description: 'Tap a trace to see where its time went.',
        datasource: { type: 'tempo', uid: tempo },
        targets: [
          {
            queryType: 'traceql',
            tableType: 'traces',
            limit: 20,
            query:
              '{ resource.service.name = "msgr" && kind = server && (duration > 500ms || status = error) }',
          },
        ],
        transformations: [
          {
            id: 'organize',
            options: {
              excludeByName: { Service: true, nested: true },
              // What and how long first: all a phone has room for.
              indexByName: {
                Name: 0,
                Duration: 1,
                'Start time': 2,
                'Trace ID': 3,
              },
              renameByName: {
                Name: 'Request',
                Duration: 'Took',
                'Start time': 'When',
                'Trace ID': 'Trace',
              },
            },
          },
        ],
        options: { showHeader: true },
        fieldConfig: {
          defaults: {},
          overrides: [
            override('Took', { 'custom.width': 70 }),
            override('When', { unit: 'dateTimeFromNow', 'custom.width': 105 }),
            override('Trace', { 'custom.width': 80 }),
          ],
        },
      },
    ],
    [
      8,
      8,
      lines(
        'Memory',
        'The host ends the server at the dashed line, 512 MB.',
        [
          ['All told', `max(${ours('process_memory_usage_bytes')})`, BLUE],
          ['JavaScript', `max(${ours('process_memory_heap_bytes')})`, ORANGE],
        ],
        { unit: 'bytes', limit: MEMORY_LIMIT, max: MEMORY_LIMIT * 1.1 }
      ),
    ],
    [
      8,
      8,
      lines(
        'CPU',
        'Of one CPU; the free instance gets a tenth, the dashed line.',
        [
          [
            'CPU',
            `sum(rate(${ours(
              'process_cpu_time_seconds_total'
            )}[$__rate_interval]))`,
            BLUE,
          ],
        ],
        { unit: 'percentunit', limit: CPU_LIMIT }
      ),
    ],
    [
      8,
      8,
      lines(
        'Everyone waited',
        'The longest the server was too busy to answer anyone, each minute.',
        [
          [
            'Longest wait',
            `max(${ours('process_event_loop_delay_seconds')})`,
            BLUE,
          ],
        ],
        { unit: 's' }
      ),
    ],
  ];

  let x = 0;
  let y = 0;
  return {
    uid: 'msgr',
    title: 'Msgr',
    timezone: 'browser',
    time: { from: 'now-24h', to: 'now' },
    refresh: '1m',
    schemaVersion: 39,
    panels: panels.map(([h, w, panel], index) => {
      if (x + w > 24) x = 0;
      const gridPos = { h, w, x, y };
      x += w;
      if (x === 24) y += h;
      return {
        ...panel,
        id: index + 1,
        gridPos,
        targets: panel.targets.map((target, i) => ({
          refId: String.fromCharCode(65 + i), // A, B, …
          datasource: panel.datasource,
          ...target,
        })),
      };
    }),
  };
}
