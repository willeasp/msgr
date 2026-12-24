# 22. Telemetry says what happened, never to whom

Date: 2026-12-23 · Status: accepted

## Context

All we knew of the running server was Render's log: its last lines, on a
desktop page, gone after a while. Whether answers were slow, what they waited
for, how near the 512 MB limit it was or that something had failed for someone
only showed if they said so.

It has to be free, readable on a phone, and readable by Claude working in this
repository. And this is a chat: whatever leaves the server must not carry what
people write, or who they are.

## Decision

- **Metrics, traces and logs go to Grafana Cloud's free plan**, by
  OpenTelemetry's protocol (OTLP), straight from the server. The plan needs no
  card, doesn't expire, and drops what's over its limits instead of billing:
  10,000 series, 50 GB each of logs and traces a month, kept 14 days. Msgr
  makes some 300 series per process in ordinary use, and about 1,200 if
  everything in it is used.
- **It's off without `OTEL_EXPORTER_OTLP_ENDPOINT`**, and OpenTelemetry's SDK
  isn't even loaded: at a tenth of a CPU it takes one to two seconds of a wake
  that takes about a minute, and 8 MB.
- **OpenTelemetry's API is the port.** What measures calls it directly, and it
  does nothing until `infrastructure/telemetry.ts`, picked by `main.ts`, gives
  it somewhere to send. `domain/` and `application/` never see it (ESLint
  refuses it there): `main.ts` wraps their ports in `traced`, which times every
  call to them.
- **We measure by hand, not with OpenTelemetry's automatic instrumentation**,
  which records addresses and queries as they are. Here an address can hold a
  sign-in link's code (whoever has it takes over the account), an invite's or
  GIPHY's key. Requests are named by their route, operations by the schema's
  own first field, calls by the port's method. Nothing a client sends becomes a
  name: anyone could send a new one each time and use up the series.
- **The console is the log.** What's written to it is sent too, under the trace
  it was written in: words and errors' stacks, never an error's other
  properties, and email addresses and ids taken out. Prisma's errors quote the query and
  Postgres's the row, messages, names and password hashes included, so of those
  goes only which call it was and how it failed; the host's own log has the
  rest. What a client got wrong isn't logged at all: it would be in the client's
  words, and look like our mistake. A push that fails may be the doing of
  whoever registered the browser, so it's only a warning, and says how, not
  where.
- **The dashboard and the alerts are code** (`grafana/`), put in place by
  `npm run grafana`, made for a phone's one column.

## Consequences

- Grafana Labs sees how much Msgr is used and when, and the words of its
  errors. Ours never quote a message.
- Someone's problem can't be looked up by who they are. Ask them when it
  happened.
- The database isn't measured on a timer, as it sleeps when nobody asks it
  anything, and asking every minute would use up its free hours. Its size stays
  on the admin page.
- What the live feed looks up for its events, and what goes on once a request is
  answered (a push, a call's note), is timed but not traced.
- What happens in browsers isn't measured: a crash of the page there is still
  only known if someone says so, and so is how a call looks and sounds. The
  server knows how each call went, how many lines broke off and how much it
  carried itself; what goes straight between two pages it never sees.
- What's measured in a process's last minute is lost if the host kills it (out
  of memory). A deploy, a sleep and a crash send it first.
- Any other OTLP endpoint takes the same two variables.

## Considered

- **Grafana, Prometheus, Loki and Tempo on a Raspberry Pi at home.** Free too,
  and nobody else would see any of it. But Render would have to reach into a
  home network, four services would need upkeep, and a power cut would take the
  history along. It's a change of two variables away if Grafana Cloud's plan
  goes.
- **A page in Msgr's own admin.** It's down exactly when it's needed, and
  storing the numbers would keep the database awake.
