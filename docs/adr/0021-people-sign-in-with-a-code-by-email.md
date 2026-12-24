# 21. People sign in with a code by email

Date: 2026-12-23, six digits since 2026-12-24 · Status: accepted · Amends 3 and 19

## Context

Passwords were the one thing people had to remember, and forgot. Getting back
in then took an admin and a link (ADR 19). They're also the one secret people
bring from elsewhere: reused, guessed and leaked by other sites. And nothing
proved that an account's email was its person's.

## Decision

- **There are no passwords to type.** On the sign-in page someone gives their
  email and gets a code there; typing it signs them in. Whoever reads the
  mail is its owner. Sessions last 30 days, as before, so it's asked rarely.
- **A code is six digits**, works for 15 minutes, once, and is given up on
  after five tries. A code rather than a link: it's read off a phone's lock
  screen, typed on whichever device asked, fills itself in where the phone
  offers to, and isn't spent by a mail scanner that opens links. It was eight
  digits for a day: more to type than people expect of a code, and a mail app
  took them for a phone number and made them a link to call.
- **It works only where it was asked for.** Each request has an id of 128
  random bits, told to the browser that asked and nobody else, and the code
  is no use without it. So nobody can guess at a request someone else made, or
  use up its tries, and a code read out to a stranger lets them in only if
  they asked for it. Of both, the database keeps only hashes: the id's, and
  the code's together with the id, as a hash of six digits alone is found
  in a second.
- **Guessing is slow, and seen.** An email can be sent six codes every four
  hours. That count is in memory, so a restart, or the free plan's sleep,
  starts it again, which six digits can't afford. So the database counts too:
  an email's requests give 30 tries a day, all together, and then it's sent
  no more codes. Those still out count as if every try were used, so nobody can
  gather them to guess at later; and they go on working, so nobody can spoil the
  one someone is waiting for. That's 30 guesses among a million: kept up every
  day for a year, about one chance in 90, with six mails nobody asked for each of
  those days.
- **The answer never says who's here.** Asking for a code answers the same,
  and as fast, whether or not the email has an account; the mail is sent
  after the answer. An email nobody has gets none.
- **Joining takes an invite, a name and a code.** So every new account's
  email is proved, and an admin's email can join with anyone's invite. Whoever
  has joined already is signed in, and the invite kept for someone new. An
  invite can write to addresses nobody here has, so it too sends only six.
- **Mail goes through Resend's HTTP API** (`RESEND_API_KEY`, `MAIL_FROM`),
  behind the `Mailer` port. Render's free plan closes the ports SMTP needs,
  and mail from a home address is taken for spam. Its free plan's 100 a day
  is many times what a few friends need. The mail is plain text, with no link
  and nothing to track. Production doesn't start without the two settings,
  since nobody could sign in; development prints mail in the terminal.
- **Msgr can email an invite too**, from Invite a Friend…, to someone who isn't
  here yet, in the inviter's name. It's an invite of its own, kept with the
  email it went to, and lets in nobody else: the page has that email filled in,
  and joining still takes a code sent there, since the link alone may have been
  forwarded. That mail does have a link, which opening doesn't spend. The link
  on screen, to copy or share, lets in whoever gets it, as before. Anyone signed
  in can have Msgr write to anyone, so a person sends six every four hours, an
  address is sent no more, and all together get 40 of Resend's 100 a day, as
  codes need the rest.
- **An admin's link stays, as the way in when mail isn't.** What was a
  password reset is a **sign-in link**: Special → Send a Sign-In Link…, or
  `npm run sign-in-link`. It signs its person in when they press the button,
  ends every other session they had, and forgets their password. Its address
  is still `/reset/:code`, and its table still `PasswordReset`, so links and
  apps from before keep working.
- **An admin can change anyone's email**, from Special → Change an Email….
  Nothing checked an email until now, and some people made one up. They tell the
  admin their real one however they usually talk, and the admin's word is taken
  for it, as it is for who gets a link. They stay signed in where they are.
  Changing one's own would take a code sent to the new address; nobody has
  needed it.
- **Passwords go in two steps**, since a kept shell may be a version behind
  (ADR 11). This one stops asking for them, and deprecates `login`, `signUp`
  and the three password reset operations. They still work, but for `signUp`,
  which says to reload: it proved no email, so someone invited could make an
  account for another's, whose person would later be signed in to it beside
  them. The next removes them all, the column and bcrypt.

## Consequences

- Signing in needs Resend and the person's mail to be up. When either isn't,
  whoever is signed in stays so, and an admin's link lets in anyone else.
- An account is as safe as its person's mailbox.
- Someone who joined with an address that isn't theirs, before it was
  proved, can't get a code until an admin changes it. If the address is really
  someone's, that person can get one, and sign in to the account.
- Someone who knows an email can use up its codes or its tries, and keep its
  person from getting one for up to a day. An admin's link gets around it.
- Until the next step, a password from before still signs in, though nothing
  asks for it.
- Someone who opened their invite in an app kept from before has to reload it
  to join.
