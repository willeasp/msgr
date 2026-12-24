# 11. The app's shell is kept on the device; chats are not

Date: 2026-10-22 · Status: accepted

## Context

Opened from a phone's Home Screen after 15 quiet minutes, Msgr showed Render's
loading page for about a minute while the free service woke ([ADR 5](0005-free-single-instance-hosting.md)):
the page itself came from the sleeping server. Then, if the server hadn't
answered `me`, the app sent a signed-in person to the login page, as it did for
any failed request: a tunnel or a bad signal signed people out too.

An uptime monitor now keeps the server awake, but deploys, a monitor's misses
and phones' networks still leave requests unanswered.

## Decision

- **The service worker keeps the shell.** `public/sw.js` keeps `index.html`,
  the hashed assets, the fonts and the icons, and answers every page load with
  this version's `index.html`, and assets from what it keeps. The build writes
  its `VERSION` (a hash of every file) and the `SHELL` list into `dist/sw.js`
  (`vite.config.ts`), so each build changes its bytes and browsers install it.
  `/graphql` and `/healthz` never go through it.
- **Chats are never kept on the device.** Everything a person wrote comes from
  the server, as before. Opening with no network shows the desktop and says
  so; nothing can be read or sent offline.
- **A new version takes over at once**, and pages already open keep working:
  the previous version's shell, with every asset an open page may still ask
  for, stays until the next one. The page then offers **Special → Restart to
  Update**. A Home Screen app looks for a new version whenever it comes back
  to the screen, at most every ten minutes.
- **Only `me: null` is signed out.** A request that never reached a server able
  to answer is asked again with backoff, queries only, never mutations
  (`lib/connection.ts`). Until the first answer the app shows the desktop, and
  after a moment why it's waiting (`Connecting`). Someone already in stays in
  while a refetch is retried.
- **The server answers at once.** It listens before the database is ready:
  the app answers, GraphQL and `/healthz` wait, so a deploy whose migration
  fails never looks healthy. It runs the Prisma CLI only when a migration is
  pending (or one is half-done, which the CLI refuses), and one query tells it
  that in milliseconds. A shutdown waits for a migration under way.
- **The previous shell is kept for the pages still running it.** The worker
  records which shell is active and which it replaced, rather than trusting
  the order caches were made in, and a failed install leaves no empty one
  behind.

## Consequences

- From the Home Screen the desktop appears at once, network or not; a waking
  server costs its minute, and no longer shows Render's page or signs anyone
  out.
- **The API changes in two steps.** A shell can be one version behind the
  server it talks to, so a field or argument the app uses is deprecated in one
  release and removed in a later one, never in the same.
- **A device not opened for longer is further behind, once.** Its first visit
  is answered by the shell it kept, however old, while the newest installs;
  the next visit, or Restart to Update, runs the newest. If what that old
  shell asks for is gone, that one visit fails, and says so. Removing the
  fields ADRs 12 and 18 deprecated (December 2026) did this to two:
  a shell from before 24 October 2026, 03:09 (CEST), which read `bits`, says
  "Msgr couldn't open"; one from then until 28 October reads everything, but
  every send says Not Sent., words too, since its one `sendMessage` names
  input types that are gone.
- A deploy reaches an open app the next time it's opened from scratch, or by
  Restart to Update; until then it runs the version it loaded.
- Testing the shell needs a production build: the development server's
  `sw.js` keeps nothing. `apps/e2e/tests/shell.spec.ts` opens it offline and
  with the server refusing.
