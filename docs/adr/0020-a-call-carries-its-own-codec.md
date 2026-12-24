# 20. A call carries its own codec, over WebRTC

Date: 2026-12-23 · Status: accepted

## Context

People in a chat should be able to see and hear each other, and it should look
like the rest of Msgr: black and white, dithered, a little crunchy. It should
also cost next to nothing to use, as pictures, movies and sounds do, and hold
up on a train.

WebRTC gives browsers a video call nearly for free: `addTrack` twice and a
little signalling. What it gives is colour video of a megabit or so a second
each way, squeezed from the network whether anyone needs it or not, which
we'd then dither. At the few kilobits we'd like to spend, its video codecs
have too little left to show a face, and its voice alone (Opus, 24 to 32
kbit/s) takes more than our whole call. And where two people's networks won't
let them reach each other, a call needs a relay (TURN), which on free hosting
we don't have.

What WebRTC does that nothing else in a browser can is find a way straight
from one page to another, through their routers, and carry packets over it
encrypted, without resending or queueing them.

## Decision

- **WebRTC carries it, and nothing more.** Each two people in a call have one
  data channel, unordered and never resent (`maxRetransmits: 0`), negotiated
  beforehand so it opens without a word. Its packets hold our own pictures and
  voice (`libs/media`: `light.ts`, `voice.ts`, `packet.ts`). WebRTC's own media
  isn't used.
- **A picture is light, not ink.** The camera's middle square goes at 128×128
  in greys, 8 times a second as movies do, coded coarsely by a small video
  codec: blocks foretold from the picture before, moved half a pixel at a
  time, or from their neighbours, then HEVC's whole-number transform and the
  movies' range coder. The screen that shows it dithers it, at its own size.
  Dots are nearly noise as soon as anything moves: the ink of a moving face
  costs three to five times what the light it was made from does, and
  dithering hides just what coarse light loses.
- **A voice is a sound.** The same frames and bands as ADR 8's, so a call
  sounds like Msgr's sounds, but each packet coded on its own.
- **One moment, one packet.** Every 120 ms, by the microphone's own time, a
  page makes one packet of what was said and how it looked, and sends the same
  one to everyone. It leaves out what there's nothing of: silence and a camera
  that's off cost nothing, and what a page says of what it has heard rides
  along. Few packets matter as much as small ones, since each is wrapped in
  some 90 bytes of the network's own.
- **Nothing is ever sent again, and nothing waits.** A picture is coded from
  one its readers have said they have, so a lost one costs only itself; a voice
  lost is said again in the next packet where packets are being lost; anything
  later than the next would only be late. The odds everything is coded with
  were learned beforehand (`libs/media/scripts/learn.ts`), so a packet needs
  nothing before it.
- **The server is the way round.** Everyone has a line to the call, a
  WebSocket at `/calls/:id` on the app's own origin and session. It says who
  is in the call and passes what they say to find each other; and until two
  pages have a way straight across, or whenever it's gone, their packets go
  that way too. A call so small needs no TURN server: relaying one costs the
  server about what its pictures' bytes are. Packets that can't go at once are
  dropped, not queued.
- **A call is the server's to keep, in memory.** `domain/call.ts` has the
  rules (one per chat, eight people, who it rings for, when it's over) and
  `application/switchboard.ts` keeps the calls that are on, in process memory
  as typing and the feed are (ADR 5). `Chat.call` shows one that's on, and
  `callChanged` says so live. What stays is a message, its note: "Call, 12
  min", or "Missed call". The note keeps whom the call rang for in vain
  (`missedBy`): it's unread to them, and they're told of it; to everyone else
  it's no news, nor does it read what came before it, though it stands as sent
  by whoever called.
- **It rings in direct and group chats, not in channels.** Anyone may join a
  channel, so a channel's call only shows that it's on, for its people to
  join.
- **The page's rules are pure.** `lib/call.ts` is one end of a call, whole but
  for the devices, and its tests run several against each other over a network
  of their own that loses, delays and reorders. The microphone and the speaker
  are `audio`'s (ADR 9), which a call holds from its first moment to its last.
- **Its cost is on screen.** The call's window shows the kilobytes a second it
  takes, both ways.

## Consequences

- Between two people it takes about 20 kbit/s each way, IP and UDP headers
  included (`npm run measure`: 20 for Chromium's pretend camera, 22 for a clip
  of someone speaking): some 18 MB an hour in all. A common video call takes
  fifty times that.
- Everyone sends to everyone (a mesh), so eight people send seven times one
  person's packet each. At this size that's at most some 150 kbit/s, and it's
  why the limit isn't higher.
- **People in a call can see each other's network addresses**, as in any call
  straight across; and a public STUN server (`STUN_URL`, Cloudflare's unless
  it's set) sees that an address asked for itself. Empty, `STUN_URL` asks
  nobody, and only people on one network find each other; the rest go through
  the server. [SECURITY.md](../../SECURITY.md) says so.
- The codec is ours to keep. `CALL_VERSION` names what a packet's bytes mean,
  and the server turns away a page that says another, asking it to restart to
  update: two versions never meet in a call. Changing a constant in `light.ts`
  or `voice.ts` means raising it, and learning the odds again.
- Nobody will mistake it for a sharp picture: 128 pixels of grey is a face and
  a wave, not a document held up to the camera.
- A restart of the server ends every call, and a call can't outgrow one
  instance, as the feed can't (ADR 5).
- iOS stops a page's camera while its app is put away, and may stop its
  microphone and sound, so a call on an iPhone is for while Msgr is on screen;
  it picks itself up when they come back.
- Real phones and real routers can't be had in the tests, which run Chromium
  against itself: [manual testing](../manual-testing.md) covers those.
