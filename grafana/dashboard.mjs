/*
 * The dashboard, made for a phone: Grafana stacks these panels in one column
 * there, so they come in the order they're worth reading. What each number
 * means is in apps/api/src/graphql/telemetry.ts and
 * apps/api/src/infrastructure/{telemetry,traced}.ts.
 */

const MINUTE = '1m'; // How often Msgr sends its metrics.
const MEMORY_LIMIT = 512 * 1024 * 1024; // Render's free instance,
const CPU_LIMIT = 0.1; // which has a tenth of a CPU.

const BLUE = '#338ced';
const ORANGE = '#e76624';
const AQUA = '#00a888';
const YELLOW = '#d28e05';
const MAGENTA = '#e24d8b';
const GREEN = '#0aac23';
const WARNING = '#fbb315';
const CRITICAL = '#dc3c3d';

/** How long the quickest `share` of them took at most, over each `window`, for each `by`. */
const quantile = (
  share,
  metric,
  { by, window = '$__rate_interval', from = (rate) => rate } = {}
) =>
  `histogram_quantile(${share}, sum by (${['le', by]
    .filter(Boolean)
    .join(', ')}) (${from(`rate(${metric}_bucket{job="msgr"}[${window}])`)}))`;
const OPERATION = 'msgr_operation_duration_seconds';
/**
 * Exactly how many over the whole time shown. Each process counts from zero
 * under an id of its own, so what it reached less where it stood as the time
 * began is right, where `increase` guesses beyond its first and last sample:
 * a fifth too many for a server awake for five minutes.
 */
const total = (series, by = '') => {
  const reached = `sum by (${by}) (max_over_time(${series}[$__range]))`;
  return `${reached} - (sum by (${by}) (${series} offset $__range) or ${reached} * 0)`;
};
const operations = (labels) => `msgr_operations_total{job="msgr"${labels}}`;

const steps = (...pairs) => ({
  mode: 'absolute',
  steps: pairs.map(([value, color]) => ({ value, color })),
});
const color = (name, fixedColor) => ({
  matcher: { id: 'byName', options: name },
  properties: [{ id: 'color', value: { mode: 'fixed', fixedColor } }],
});

/** @param {{prometheus: string, loki: string, tempo: string}} sources The data sources' uids. */
export function dashboard({ prometheus, loki, tempo }) {
  const metrics = { type: 'prometheus', uid: prometheus };
  const series = (expr, legendFormat, extra = {}) => ({
    datasource: metrics,
    expr,
    legendFormat,
    interval: MINUTE,
    ...extra,
  });
  const now = (expr, legendFormat) =>
    series(expr, legendFormat, { instant: true, range: false });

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
      overrides: overrides.map(([name, properties]) => ({
        matcher: { id: 'byName', options: name },
        properties: Object.entries(properties).map(([id, value]) => ({
          id,
          value,
        })),
      })),
    },
  });

  const lines = (
    title,
    description,
    targets,
    { unit, colors = [], limit, max }
  ) => ({
    type: 'timeseries',
    title,
    description,
    datasource: metrics,
    targets,
    options: {
      legend: {
        showLegend: targets.length > 1 || colors.length > 1,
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
        color: { mode: 'fixed', fixedColor: BLUE },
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
      overrides: colors.map(([name, fixed]) => color(name, fixed)),
    },
  });

  const panels = [
    [
      4,
      24,
      numbers(
        'Right now',
        'Asleep is normal after 15 minutes without visitors.',
        [
          now(
            'count(process_uptime_seconds{job="msgr"}) or vector(0)',
            'Server'
          ),
          now('sum(msgr_sockets{job="msgr"})', 'Apps open'),
          now(
            `max(process_memory_usage_bytes{job="msgr"}) / ${MEMORY_LIMIT}`,
            'Memory'
          ),
          now('max(process_uptime_seconds{job="msgr"})', 'Up for'),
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
                [0.85, CRITICAL]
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
            total(operations(',operation="mutation sendMessage",outcome="ok"')),
            'Messages'
          ),
          now(total(operations('')), 'Requests'),
          now(
            total(operations(',outcome="INTERNAL_SERVER_ERROR"')),
            'Went wrong'
          ),
          now(quantile(0.95, OPERATION, { window: '$__range' }), 'Slow'),
        ],
        [
          ['Went wrong', { thresholds: steps([null, 'text'], [1, CRITICAL]) }],
          [
            'Slow',
            {
              unit: 's',
              decimals: 2,
              thresholds: steps([null, 'text'], [1, WARNING], [3, CRITICAL]),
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
          series(quantile(0.5, OPERATION), 'Usually'),
          series(quantile(0.95, OPERATION), 'Slow (95%)'),
        ],
        {
          unit: 's',
          colors: [
            ['Usually', BLUE],
            ['Slow (95%)', ORANGE],
          ],
        }
      ),
    ],
    [
      8,
      12,
      lines(
        'What it waits for',
        'The slowest twentieth of calls to each.',
        [
          series(
            quantile(0.95, 'msgr_call_duration_seconds', {
              by: 'what',
              // Every repository (db.messages, db.chats, …) is the database.
              from: (rate) =>
                `label_replace(${rate}, "what", "$1", "port", "([a-z]+).*")`,
            }),
            '{{what}}'
          ),
        ],
        {
          unit: 's',
          colors: [
            ['db', BLUE],
            ['push', ORANGE],
            ['giphy', AQUA],
            ['links', YELLOW],
            ['passwords', MAGENTA],
            ['storage', GREEN],
          ],
        }
      ),
    ],
    [
      9,
      24,
      {
        type: 'table',
        title: 'What people do',
        datasource: metrics,
        targets: [
          now(`(${total(operations(''), 'operation')}) > 0`, ''),
          now(
            quantile(0.95, OPERATION, { by: 'operation', window: '$__range' }),
            ''
          ),
        ].map((target, i) => ({
          ...target,
          refId: 'AB'[i],
          format: 'table',
        })),
        transformations: [
          {
            id: 'joinByField',
            options: { byField: 'operation', mode: 'inner' },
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
            {
              matcher: { id: 'byName', options: 'Slow (95%)' },
              properties: [
                { id: 'unit', value: 's' },
                { id: 'decimals', value: 2 },
              ],
            },
            ...[
              ['Times', 65],
              ['Slow (95%)', 90],
            ].map(([name, width]) => ({
              matcher: { id: 'byName', options: name },
              properties: [{ id: 'custom.width', value: width }],
            })),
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
        targets: [
          {
            datasource: { type: 'loki', uid: loki },
            expr: '{service_name="msgr"}',
          },
        ],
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
            datasource: { type: 'tempo', uid: tempo },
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
            ['Took', 70],
            ['When', 105, { id: 'unit', value: 'dateTimeFromNow' }],
            ['Trace', 80],
          ].map(([name, width, ...more]) => ({
            matcher: { id: 'byName', options: name },
            properties: [{ id: 'custom.width', value: width }, ...more],
          })),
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
          series('max(process_memory_usage_bytes{job="msgr"})', 'All told'),
          series('max(process_memory_heap_bytes{job="msgr"})', 'JavaScript'),
        ],
        {
          unit: 'bytes',
          limit: MEMORY_LIMIT,
          max: MEMORY_LIMIT * 1.1,
          colors: [
            ['All told', BLUE],
            ['JavaScript', ORANGE],
          ],
        }
      ),
    ],
    [
      8,
      8,
      lines(
        'CPU',
        'Of one CPU; the free instance gets a tenth, the dashed line.',
        [
          series(
            'sum(rate(process_cpu_time_seconds_total{job="msgr"}[$__rate_interval]))',
            'CPU'
          ),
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
          series(
            'max(process_event_loop_delay_seconds{job="msgr"})',
            'Longest wait'
          ),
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
          refId: 'ABCDEF'[i],
          ...target,
        })),
      };
    }),
  };
}
