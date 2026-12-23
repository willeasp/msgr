/*
 * What's worth a message. Each is quiet while there's nothing to measure: the
 * server sleeps when nobody's there, and that's no fault. That it's down
 * altogether only something outside it can tell (docs/observability.md).
 */

import { counted, OPERATION, ours, quickest } from './queries.mjs';

const MEMORY_LIMIT = 512 * 1024 * 1024;

/**
 * @param {{prometheus: string, loki: string}} sources The data sources' uids.
 * @param {{folder: string, receiver: string, dashboard: object}} where They're
 * kept, whom they tell, and the dashboard whose panels they link to.
 */
export function alerts({ prometheus, loki }, { folder, receiver, dashboard }) {
  const rule = ({
    uid,
    title,
    summary,
    panel,
    source,
    expr,
    above,
    minutes,
  }) => ({
    uid: `msgr-${uid}`,
    title,
    folderUID: folder,
    ruleGroup: 'msgr',
    orgID: 1,
    condition: 'above',
    for: `${minutes}m`,
    noDataState: 'OK',
    execErrState: 'OK',
    annotations: {
      summary,
      __dashboardUid__: dashboard.uid,
      __panelId__: String(
        dashboard.panels.find(({ title }) => title === panel).id
      ),
    },
    notification_settings: { receiver },
    data: [
      {
        refId: 'value',
        datasourceUid: source,
        relativeTimeRange: { from: 900, to: 0 },
        model: { refId: 'value', expr, instant: true, queryType: 'instant' },
      },
      {
        refId: 'above',
        datasourceUid: '__expr__',
        model: {
          refId: 'above',
          type: 'threshold',
          expression: 'value',
          conditions: [{ evaluator: { type: 'gt', params: [above] } }],
        },
      },
    ],
  });

  return {
    title: 'msgr',
    folderUid: folder,
    interval: 300,
    rules: [
      rule({
        uid: 'errors',
        title: 'Something went wrong',
        panel: 'What it said',
        summary:
          'Errors in ten minutes: {{ $values.value.Value }}. “What it said” on the dashboard says which.',
        source: loki,
        // Less what the socket library calls an error of ours when a client
        // sends it nonsense, which anyone can.
        expr: 'sum(count_over_time({service_name="msgr"} | severity_text="ERROR" != "Internal error emitted on a WebSocket socket" [10m]))',
        above: 0,
        minutes: 0,
      }),
      rule({
        uid: 'memory',
        title: 'Nearly out of memory',
        panel: 'Memory',
        summary:
          '{{ $values.value.Value | humanizePercentage }} of 512 MB; the host restarts the server when it runs out.',
        source: prometheus,
        expr: `max(${ours('process_memory_usage_bytes')}) / ${MEMORY_LIMIT}`,
        above: 0.85,
        minutes: 5,
      }),
      rule({
        uid: 'slow',
        title: 'Answers are slow',
        panel: 'How long an answer takes',
        summary:
          'One in twenty takes over {{ $values.value.Value | humanizeDuration }}.',
        source: prometheus,
        // Only with enough of them: waking up makes a few slow every time.
        expr: `${quickest(0.95, OPERATION, { window: '15m' })}
          and on() ${counted(ours(`${OPERATION}_count`), {
            window: '15m',
          })} > 30`,
        above: 3,
        minutes: 10,
      }),
    ],
  };
}
