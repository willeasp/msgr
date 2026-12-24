# Security

Msgr is a small chat for people who know each other. This page says what it
protects, how, and where its limits are. The decisions behind it are in
[docs/adr](docs/adr/).

## Reporting a problem

Please don't open a public issue. Contact the maintainer,
[@willeasp](https://github.com/willeasp), privately on GitHub with what you
found and how to reproduce it.

## What Msgr protects

**Who can get in.** Sign-up is invite-only. An invite is a single-use link
that lasts a week, holding 128 random bits; the database stores only its
SHA-256 hash. Redeeming is one transaction, so an invite can't be spent twice.
Used, expired and made-up invites all look the same. Anyone can ask whether a
code still works (`inviteRedeemable`), so the invite page can say so before the
form; that tells a guesser nothing trying to join wouldn't. Joining takes a code
sent to the email, so every new account's email is its person's.

**Codes by email.** There are no passwords to choose, reuse or leak: whoever
signs in types a code sent to their email. A code is eight random digits, works
once, for 15 minutes, and is given up on after five tries. It works only in the
browser that asked for it, which alone knows its request's id of 128 random
bits; of both, the database stores only SHA-256 hashes, the code's together
with the id. Asking answers the same, and as fast, whether or not the email has
an account, so it doesn't tell who's here, and every code that doesn't work is
refused in the same words. The mail is plain text, with nothing to follow or
track.

**Invites by email.** Anyone signed in can have Msgr email someone who isn't here
yet an invite, in their name; it says so of someone who is, whom anyone signed in
can search for anyway. That invite lets in the email it was sent to and no other,
so forwarding it, or reading it on the way, lets nobody else in. Whoever holds its
link can see which email that is (`inviteEmail`). Each person can send six every four
hours, each address is sent six at most, and everyone together 40 a day. The
mail names its sender without anything a mail app would make a link of, so a
name can't send a stranger elsewhere.

**Guessing and flooding.** An email is sent at most six codes every four hours,
and an invite, which can write to anyone, sends at most six too. That's 30
guesses at most among a hundred million. What's counted is kept in memory, for at
most 50,000 addresses and invites, so made-up ones can't fill it; a restart, such
as waking after the free plan's sleep, starts every count again, the invites' 40
a day too. Asking for a
made-up address keeps a small row all the same, for 15 minutes, so that trying a
code takes as long as for a real one; how many come is bounded only by how fast
the server answers.

**Sign-in links.** For someone who can't get at their email, an admin
(`ADMIN_EMAILS`) can make a single-use link that lasts a day, for one person,
holding 128 random bits, of which the database stores only a SHA-256 hash. The
admin sends it however they like. A new one replaces the one before. Whoever
opens it is told whose it is, and is signed in when they press the button, in one
transaction, so it can't be spent twice. That ends every other session the person
had, closes their live feeds, stops notifying their browsers and forgets their
password. Used, replaced, expired and made-up links all look the same.

**A wrong email.** Accounts made before codes may have an email that isn't their
person's, made up or mistyped. An admin can give anyone another (Special → Change
an Email…), on the admin's word; nobody else can change any, their own included.
From then on codes go there and nowhere else, one already sent to the old address
is no use, and the person stays signed in where they are. So does anyone who got
in through the old address, until a sign-in link ends every session but its own.

**Passwords from before.** Nothing asks for one any more, but until the version
after this one the API still takes them (`login`), so that apps kept from before
go on working: hashed with bcrypt, checked against a decoy for unknown emails, 10
tries per email every 15 minutes. Joining without a code (`signUp`) is refused,
saying to reload: it never proved an email, so someone invited could have made an
account for another's and kept its password while they moved in.

**Sessions.** A signed JWT in an httpOnly, `SameSite=Lax` cookie, `Secure` in
production, valid for 30 days. Browsers never hold it anywhere JavaScript can
read. It carries its user's session version, which a sign-in link raises: one
from before is nobody's. The same cookie authenticates the live WebSocket, and WebSockets opened
by any other site are refused.

**The page.** The app and API share one origin. Responses carry a
Content-Security-Policy that allows scripts, styles and connections only from
that origin, and media only from it or from `blob:` URLs the page made itself
(a video the viewer picked, played on their device to make a movie; sounds
play through Web Audio, which needs none), and forbids framing, plus `X-Content-Type-Options: nosniff` and
`Referrer-Policy: same-origin`. Messages are rendered as text, never HTML.

**Pictures.** A photo is shrunk and dithered to 1 bit on the sender's device;
only that is uploaded, never the original or its metadata. The server takes a
picture's stated size (1 to 320 a side) only as a claim: it refuses a payload
longer than any honest picture of that size before decoding it, inflates it with
a hard cap at exactly the size's bytes, so a small DEFLATE bomb never expands in
memory, refuses a blank one, and stores its own compression, never the sender's
bytes. Browsers inflate under the same cap. WebSocket messages, which only
ever carry subscriptions, are capped at 64 KB; messages go over HTTP, where
bodies are capped at 64 KB too, more than the longest words or an avatar take, and
the socket refuses anything but a subscription. A message's picture, movie or
sound is put raw to its own address before the message
([ADR 18](adr/0018-media-goes-up-before-its-message.md)): only by someone signed
in, never from another site's page (a browser's `Origin` must be this site's),
read only up to the largest honest movie (about 0.7 MB, a longer body refused
before it's read), checked as this section says of each, and kept as an
upload only its uploader's message can take. Nobody can fetch an upload, one
never sent is forgotten within an hour, and nobody keeps more than ten waiting,
so uploads no chat shows can't fill the database. Avatars are pictures too, parsed the same way and
held to exactly 64×64. Only people who share a chat with someone are sent their
profile changes, though anyone signed in can read a name and avatar.

**Movies.** A video is cut, shrunk and dithered to 1 bit on the sender's device;
only those frames are uploaded, never the video or its sound or metadata, and the
page reads a picked file from disk as it plays, never whole into memory (a GIF's
MP4, at most 8 MB, is fetched whole first). The server
takes a movie's stated size (1 to 320 a side, 1 to 48 frames) only as a claim:
it refuses a payload longer than any honest movie of that size before decoding
it. Decoding reads exactly the frames the size says, whatever the bytes, so it
does a bounded amount of work. Any bytes decode to some movie, and a few can
decode to a busy one far bigger than they are, so the server codes the frames
again and takes only bytes identical to that: what it stores is never more than
it was sent. It refuses a movie blank in every frame. Browsers decode under the
same bounds. A movie costs the server real work (a third of a second for the
largest), so each is put in a request of its own. A mutation may select only
one field (no aliases or fragments sending many messages, or trying many
passwords, at once), and the WebSocket takes only subscriptions. Someone
signed in can still send movie after movie, each costing that work; there is
no per-person limit on sending yet, which an invite-only service can afford
for now.

**Sounds.** A recording or a sound file is cut, made one channel at 8,000
samples a second and squashed on the sender's device; only the squashed codes
are uploaded, never the recording or the file or its metadata. The server takes
a sound's stated length (2 to 3,001 frames of 20 ms, a minute at most) only as
a claim: it refuses a payload longer than any honest sound of that length
before decoding it, decodes exactly the frames the length says, whatever the
bytes, and takes only bytes identical to its own coding of what they decode to,
as for movies. It refuses a silent one. Decoding and coding a minute takes
about a tenth of a second. Making the codes into samples happens only in
browsers. Recording asks for the microphone only when someone presses Record,
and lets it go when they stop.

**Link previews.** Our server, not the reader's browser, fetches a page to
preview a link, so linked sites never see readers' addresses. Because anyone can
post a link, the fetcher is fenced in against server-side request forgery:
only `http` and `https` on ports 80 and 443; every address a name resolves to
must be public (no loopback, private, link-local, carrier-grade NAT, multicast or
reserved ranges, and no IPv4 hidden in IPv6), and the connection uses exactly
the addresses checked, so a second DNS answer can't redirect it; at most 3
redirects, each checked the same way; 5 seconds and 512 KB per page, 5 MB per
picture, at most 2 fetches at once. It sends no cookies and never logs URLs.
It only fetches the first link of a message the asker can already see, so it
can't be used to fetch anything else. Pages are read with plain scans of their
first 64 KB, never backtracking patterns, so a hostile page can't stall the
server. Pictures must be JPEG, PNG, WebP, GIF or AVIF of at most 4 megapixels,
checked from the header before `sharp` decodes them, and reach browsers only as
a 64×64 dithered bitmap.

**GIFs.** Our server, not the browser, searches GIPHY and fetches the GIFs it
finds, so GIPHY sees neither who searched nor what for, only our server's
address; the API key (`GIPHY_API_KEY`) stays on the server and is never
logged. Only someone signed in can search or fetch. The file address
`/giphy/media?url=…` fetches only from GIPHY's own media hosts over https,
every redirect checked the same way (`GiphyMedia.parse`), only stills (GIF,
JPEG, PNG, WebP) and MP4s, at most 8 MB, asked for uncompressed, streamed through
and never kept, so it can't be used to reach anything else. GIPHY has 5 seconds
to start answering and may then go quiet for at most 10; a slow reader is no
reason to stop. The browser makes the movie from it, as
from a video file; the server never decodes it. Without a key, GIFs are off.

**Video calls.** A call is its chat's participants' alone: to anyone else it
answers exactly like a missing one, and its id is random. A page's line to it
(`/calls/:id`) takes the session cookie and refuses another site's page, as
the live feed does, and closes when its user's sessions end. Two people's
packets go straight between their browsers, encrypted (DTLS) for those two;
where no way across is found they go through our server, which could then see
and hear them, though it keeps nothing and never decodes them. What a page
sends up its line is checked before anything is done with it (`CallSaid.parse`),
and at most 16 KB a message, 1.2 KB a packet and 48 KB a second, so nobody can
make the server carry much. Nor, on any socket, can they make it keep much: one
that asks and doesn't read gets no more answers, and is let go (`mind`). How
two pages may reach each other is text the server passes on without opening it,
and only the browser's WebRTC reads it; whatever still goes wrong with what a
page sent closes that page's line and nothing else. A packet's decoders are whole
numbers with a bounded amount of work whatever the bytes, and one that makes
no sense is dropped. The browser asks for the microphone and the camera when
someone calls or answers, never when it rings, and both are let go as they
hang up, and the camera whenever they turn it off.

**Privacy between users.** Only a chat's participants can read it; to anyone
else it answers exactly as if it didn't exist. The channel directory shows
names and participant counts, never messages or members. Who has read a
message, and that someone is typing, are told only to the chat's participants;
a message in someone else's chat answers Get Info exactly like a missing one.
A sender chooses each message's id, so a retry can't post it twice, but only a
random version 4 UUID, never one shaped like the server's own. Sending again
under a stored id answers with that message only to its own sender in its own
chat; anyone else is told only that the id is taken, which says that it exists
and nothing of what it holds, and 122 random bits can't be guessed.

**Notifications.** Pushes go only to the browser vendors' push services
(Google, Mozilla, Apple, Microsoft); an endpoint anywhere else is refused
before it's stored, so Msgr can't be made to call an internal address. Each
payload is encrypted for its one browser. A browser notifies one user at a
time: logging out removes it, and signing in moves it to whoever signed in.

**Telemetry.** With `OTEL_EXPORTER_OTLP_ENDPOINT` set, metrics, traces and logs
go to Grafana Cloud ([ADR 22](docs/adr/0022-telemetry-says-what-happened-never-to-whom.md)).
They say which kind of request ran, how long it took and how it went, never who
made it, what it held or its address, since addresses hold the codes
of sign-in links and invites. We put no name, email, id, message or IP address in them, nothing a client
sends becomes a metric's or a trace's name, and a trace never joins one a client
claims to be in. Logs carry what the server writes to its console: words and
stacks, never an error's other properties, with email addresses and ids taken
out. What a client got wrong isn't logged, as it would be in the client's words, and of a
database error, which quotes whole rows, only which call failed and how. They
go only over https, and the token for it is never logged. A test looks for what
mustn't be in any of it (`graphql/telemetry.test.ts`).

## Known limits

- **No server-side logout.** Logging out clears the cookie, but a copied
  session token stays valid until it expires, or its user is let back in by a
  sign-in link. Rotating `JWT_SECRET` signs everyone out.
- **As safe as your mailbox.** Whoever reads your mail can sign in as you.
- **Lockout by throttle.** Someone who knows your email can use up its codes, and
  keep you from getting one for up to four hours; those who are signed in stay so,
  and an admin's link gets around it. Someone who knows many people's could use up
  the mail service's day for everyone. The throttles live in memory and reset when
  the server restarts.
- **The mail service sees codes.** Resend, which sends them, and the mail
  servers on the way could read one, but it's no use without its request's id.
- **The day's mail can run out.** Resend sends 100 a day for nothing, and nobody
  new gets a code once they're gone. Invites get 40 of them at most, but someone
  set on it could use up the rest asking for codes.
- **Not end-to-end encrypted.** Messages are encrypted in transit (HTTPS) but
  stored readable in the database. Whoever runs the server, or holds its
  database, can read them.
- **People in a call can see each other's network addresses** (IP), which tell
  roughly where someone is, as in any call that goes straight across. To learn
  its own address a page asks a public STUN server (`STUN_URL`, Cloudflare's
  unless it's set), which sees that address and nothing of the call.
- **Push services see metadata.** They can't read a notification, but they see
  when Msgr sends one, and to which browser. A browser whose session simply
  expires, without logging out, keeps getting its user's notifications until
  someone signs in there or turns them off.
- **Channel names are public** to every user, and anyone can join any channel.
  Anyone in a channel can also add anyone else, who is notified; they can't
  refuse, only leave.
- **Linked sites see our server.** A page in a link is fetched by the server
  when someone first sees it, which tells that site the link was shared
  (from Render's address, with no cookies or personal data).
- **GIPHY sees our server's searches.** It can tell what's searched for, and
  when, from Render's address, though not by whom.
- **Read receipts can't be turned off.** Having a chat open on a visible page
  marks it read, and everyone in the chat can see when, a channel's members
  included. Typing is told to them as it happens, though never stored.
- **Admins can take over accounts.** A sign-in link signs in whoever opens it, so
  an admin, or anyone who gets into an admin's session, could use one meant for
  someone else. Msgr doesn't tell the person why; they find themselves signed out.
  An admin can also change someone's email to one they read themselves and sign in
  with a code, which the person has no way to notice.
- **An old account's email may be someone else's.** Until an admin changes it,
  whoever really has that address can ask for a code and sign in to the account.
- **Grafana sees how busy Msgr is**, when telemetry is on: how many requests of
  each kind and when, how many have the app open or are in a call, how many calls
  there were and how long, and the words of errors.
- **No account deletion** yet.

## Running it safely

- Set a long random `JWT_SECRET` (Render generates one) and never commit it.
- Give Msgr a Resend key that can only send, and keep it out of the repository.
- Set `CORS_ORIGIN` to the exact address people use, or let Render provide it.
- Serve over HTTPS only; Render does by default.
