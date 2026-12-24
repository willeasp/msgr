# 19. Admins reset passwords, with a link

Date: 2026-12-23 · Status: accepted, amended by [21](0021-people-sign-in-with-a-code-by-email.md): the link signs in, with no password to choose

## Context

Someone who forgot their password had no way back in: Msgr could neither
change a password nor prove who was asking. The usual answer, a link by email,
needs a mail service, an address to send from and its upkeep, for a chat among
people who can already reach each other some other way.

## Decision

- An admin (`ADMIN_EMAILS`) makes a **password reset** for someone, from
  Special → Reset a Password…, and sends the link however they usually talk.
  The admin knowing the person is the proof of who's asking.
- The link (`/reset/:code`) greets its person, takes a new password and signs
  them in. The admin never learns the password.
- It is an invite's twin: 128 random bits, stored only as a SHA-256 hash,
  redeemed in one transaction, checked before the password is hashed, and the
  same answer for used, expired and made-up codes. It lasts a day rather than
  a week, since it opens an account that already holds something.
- Each person has at most one (`PasswordReset`, keyed by the user): a new one
  replaces it, so a link sent to the wrong chat is undone by making another.
- Using one ends every session its person had. Sessions stay stateless tokens
  (ADR 3), but carry their user's `sessionVersion`, which a reset raises, and
  the viewer is looked up by both; a token without one, from before this, counts
  as the first. Their open sockets are closed (`LiveSessions`, in process memory
  like the PubSub) and their browsers no longer notified, until they sign in.
- An email in `ADMIN_EMAILS` signs up only with an invite from the command
  line. Signing up doesn't prove an address is yours, and an admin can now enter
  every account, so no one else invited may claim one before its owner does. The
  answer is a taken email's: it doesn't say so outright, though someone could
  work it out, which gets them nothing more.
- Not every user can make one, as they can invites: it would let anyone take
  over anyone.
- `npm run reset-password` prints the same link, for an admin locked out
  themselves.

## Consequences

- No email, and nothing to configure beyond `ADMIN_EMAILS`.
- Being an admin now means being able to enter any account, not only seeing
  the storage page. Whoever ran the server could always do so through the
  database; an admin who doesn't run it now can too.
- Someone made an admin later signs up first, then goes on `ADMIN_EMAILS`.
- A phone may open the link in the shell it kept from before there were resets,
  which shows "not found"; the new service worker opens such a page again as it
  takes over (`LINKS`, `public/sw.js`).
- The person has to ask someone, and wait for them. Fine among friends.
