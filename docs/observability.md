# Seeing how Msgr is doing

The server can send its metrics, traces and logs to [Grafana Cloud](https://grafana.com/products/cloud/)'s free plan, where a dashboard made for a phone shows them and an email says when something's wrong. What's sent never says who did something or what they wrote; [ADR 22](adr/0022-telemetry-says-what-happened-never-to-whom.md) has the reasons. Without the settings below nothing is sent.

## Set it up

1. **Account.** Sign up at [grafana.com](https://grafana.com/auth/sign-up/create-user), without a card, and pick a region in the EU, near Render's Frankfurt.
2. **Send to it.** This is done in the Grafana Cloud portal, at grafana.com under **My Account**, not in your own Grafana at `<you>.grafana.net`. Open your stack there, find its **OpenTelemetry** card, choose **Configure** and generate a token. It then shows some environment variables. Copy two of them to the service in Render, under Environment:

   - `OTEL_EXPORTER_OTLP_ENDPOINT`, such as `https://otlp-gateway-prod-eu-west-2.grafana.net/otlp`
   - `OTEL_EXPORTER_OTLP_HEADERS`, such as `Authorization=Basic%20…`

   Render restarts Msgr, and within a minute or two there's something to see. If Grafana refuses it, Render's log says `Telemetry: …`.

3. **The dashboard and the alerts.** In your Grafana (`https://<you>.grafana.net`), under Administration → Users and access → Service accounts, add one with the role **Editor** and give it a token. Then, from this repository:

   ```bash
   GRAFANA_URL='https://<you>.grafana.net' GRAFANA_TOKEN='<token>' ALERT_EMAIL='<you@example.com>' npm run grafana
   ```

   Run it again after changing anything in `grafana/`: it replaces what's there. `ALERT_EMAIL` is needed only the first time, or to change it.

4. **On the phone.** Open `https://<you>.grafana.net/d/msgr`, sign in, and add it to the Home Screen.
5. **Is it up at all?** Only something outside can tell. In Grafana, under Testing & synthetics, add an HTTP check of `https://<your-app>.onrender.com/healthz` from one place, every 10 minutes, with an alert. That's about 4,400 of the free plan's 100,000 checks a month, and it keeps the server from sleeping (see [the free plans](deploying.md#the-free-plans)).

## What's there

The dashboard goes from what matters most to what's rarely needed: whether Msgr is awake, what happened in the time shown, how calls went, whether mail and notifications got there, how long answers take and what they wait for, what people do, the server's log (tap a line for its stack and its trace), slow or failed requests (tap one to see where its time went), and how near the free instance's limits it is. A panel's ⓘ says what its numbers are.

Alerts, by email: an error in the log, memory over 85%, and answers slower than 3 seconds while people are using it.

The server sends its numbers once a minute, traces every five seconds, and everything it has left as it stops.

## Asking for it directly

For Claude, or anything else that would rather ask than look: Grafana's own API, with the service account's token as `Authorization: Bearer …`. In a Claude Code cloud session, the token is saved as a network secret for `<you>.grafana.net` in the environment, and never pasted in the chat. Claude's Grafana Cloud connector can ask the same questions.

```bash
G='https://<you>.grafana.net/api/datasources/proxy/uid'

# Metrics (PromQL): how slow is the slowest twentieth, by operation?
S='msgr_operation_duration_seconds_bucket{job="msgr"}'
curl -G "$G/grafanacloud-prom/api/v1/query" --data-urlencode \
  "query=histogram_quantile(0.95, sum by (le, operation) (max_over_time($S[1h]) - ($S offset 1h or max_over_time($S[1h]) * 0)))"

# Logs (LogQL): what went wrong today? Each has its stack and its trace_id.
curl -G "$G/grafanacloud-logs/loki/api/v1/query_range" --data-urlencode since=24h --data-urlencode \
  'query={service_name="msgr"} | severity_text="ERROR"'

# Traces (TraceQL): which requests were slow? Then one of them, whole.
curl -G "$G/grafanacloud-traces/api/search" --data-urlencode \
  'q={ resource.service.name = "msgr" && kind = server && duration > 1s }'
curl "$G/grafanacloud-traces/api/traces/<trace id>"
```

| Metric                                                                                                                                                    | Labels                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `msgr_operations_total`                                                                                                                                   | `operation` (`mutation sendMessage`, `PUT /media/:messageId/:part`; `invalid`, or `unknown` when it failed before it was read), `outcome` (`ok`, a code, or an HTTP status)                           |
| `msgr_operation_duration_seconds`                                                                                                                         | `operation`                                                                                                                                                                                           |
| `msgr_port_duration_seconds`                                                                                                                              | `port` (`db.messages`, `mail`, `push`), `operation` (`append`), `error_type` (none when it went well; `MailRefused` for an address no mail can go to, `PushGone` for a browser that has unsubscribed) |
| `msgr_sockets`                                                                                                                                            | `kind` (`feed`, an app that is open; `call`, someone in a call)                                                                                                                                       |
| `msgr_calls_total`                                                                                                                                        | `outcome` (`answered`; `missed`, or turned down; `alone`, when nobody came to a channel's; `interrupted`, when the server stopped)                                                                    |
| `msgr_call_time_seconds_total`                                                                                                                            |                                                                                                                                                                                                       |
| `msgr_call_lines_total`                                                                                                                                   | `outcome` (`lost`, also to the server stopping; `left`, when their person hung up; or what the server closed it for: `ended`, `declined`, `unanswered`, `elsewhere`, `missing`, `full`, `outdated`)   |
| `msgr_call_relayed_bytes_total`                                                                                                                           |                                                                                                                                                                                                       |
| `process_memory_usage_bytes`, `process_memory_heap_bytes`, `process_cpu_time_seconds_total`, `process_event_loop_delay_seconds`, `process_uptime_seconds` |                                                                                                                                                                                                       |

Each process has its own `instance`, counts from zero, and its `service_version` is the commit it runs. The free instance sleeps so often that `rate` and `increase` miss much of what it did, so count as [`grafana/queries.mjs`](../grafana/queries.mjs) does: what each process reached, less where it stood as the time began.

## Trying it locally

Grafana with everything behind it, in one container:

```bash
docker run -d --name msgr-grafana -p 3000:3000 -p 4318:4318 grafana/otel-lgtm
npm run grafana                                                    # the dashboard, at localhost:3000/d/msgr (admin, admin)
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 npm run dev
```

Alerts are evaluated there but not sent anywhere.
