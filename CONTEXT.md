# Messaging

People join by invite, sign in, open chats with each other and exchange messages that arrive live.

## Language

### People

**User**:
Someone with an account: an id, a unique email and a profile.
_Avoid_: Account, member

**Profile**:
What a user shows others of themselves: a display name and an avatar, changed together. Everyone who shares a chat with them sees a change at once.

**Avatar**:
A user's own picture, exactly 64×64, drawn or dithered from a photo's middle square; or none. With none, their face is the default: a pattern made from their id.
_Avoid_: Profile picture (in code), photo

**Face**:
How a user appears beside their messages and on their direct chat in the list: their avatar, or else the default pattern.
_Avoid_: Identicon (that's only the default)

**Viewer**:
The signed-in user a request is made on behalf of. Every rule is phrased from the viewer's side.
_Avoid_: Current user, me, actor

**Session**:
Proof, as a signed and expiring token, that the bearer is a given user. It is issued for a code or a sign-in link, which ends every one its user had before, and travels as an httpOnly cookie, over HTTP and WebSocket alike. Clients without cookies may pass it as a WebSocket connection parameter.
_Avoid_: Auth, JWT (that's the encoding)

**Invite**:
A single-use way in for someone new: a secret code, shared as a link, that lasts a week. Users make them, and send the link themselves or have Msgr email one, which then lets in that email alone; the very first comes from the `npm run invite` command. Joining with one, by a code sent to the newcomer's email, starts a direct chat between the newcomer and whoever made it. Used, expired and unknown invites are indistinguishable.
_Avoid_: Invitation code, referral, token

**Code**:
Eight digits emailed to someone to prove an address is theirs, which signs them in or lets them join. It works once, for 15 minutes and five tries, and only with the id of the **code request** it answers, which the browser that asked alone has. Wrong, used, expired and unknown ones are indistinguishable. Someone whose account has an email that isn't theirs is given another by an admin.
_Avoid_: Password, one-time password, OTP, magic link, token

**Sign-in link**:
A single-use way back in for someone who can't get at their email: a secret code, shared as a link, that lasts a day. Only an admin makes them (or the `npm run sign-in-link` command), one at a time per person. Using one signs its user in, and out everywhere else. Used, replaced, expired and unknown ones are indistinguishable.
_Avoid_: Password reset, recovery, magic link

### Conversations

**Chat**:
A conversation between participants. It is a direct chat, a self chat, a group chat or a channel.
_Avoid_: Conversation, room, thread

**Direct chat**:
A chat between exactly two users. Any two users share at most one. It has no title of its own and is titled by its counterpart's name.
_Avoid_: 1-on-1, DM, private chat

**Self chat**:
A chat with only one user in it, for notes to themselves: opened from New Chat, titled by their own name, never unread and never notifying. Everyone has at most one. Clients see it as a direct chat whose counterpart is the viewer.
_Avoid_: Saved messages, notes chat

**Group chat**:
A chat with its own title and any number of participants. Two people can share a group chat as well as their direct chat.

**Channel**:
A chat with a name like `#general` that any user can find, join and leave; it is created by its first join. Its participants can also add other users to it. Names are lower-case letters, digits and dashes.
_Avoid_: Room, public chat

**Participant**:
A user who is part of a chat. Only participants can see a chat, read it or post to it. To anyone else the chat does not exist.
_Avoid_: Member

**Counterpart**:
The other participant of a direct chat, as seen by the viewer.

**Message**:
Text, a picture, a movie or a sound, or text with one of them, posted by a participant to a chat at a point in time; never neither, and never two of a picture, a movie and a sound. Text is trimmed and non-blank. Or a call's note, which nobody writes.

**Picture**:
A black-and-white image in a message, 1 to 320 pixels a side, drawn in the paint window or dithered from a photo on the sender's device. It is never blank.
_Avoid_: Image, attachment, file

**Drawing**:
A picture made in the paint window, 256×160 when started blank. Stored and sent like any other picture. Also what's drawn over a movie in the paint window: the same over every frame, and drawn into them when it's sent.
_Avoid_: Doodle, sketch

**Movie**:
A black-and-white moving picture in a message: 1 to 320 pixels a side and 1 to 48 frames, played at 8 frames a second and looping, like a GIF, with nothing to pause or wind. Made on the sender's device from up to 6 seconds of a video no longer than 10 minutes, or from a GIF, perhaps drawn on. It is never blank.
_Avoid_: Video (that's the file it's made from), clip, GIF (that's what it can be made from)

**GIF**:
One of GIPHY's, found by searching from Attach → GIF… (or among what's trending), which the sender's device makes into a movie: its first 6 seconds, in black and white. Once sent it's a movie like any other; nothing remembers it came from GIPHY.
_Avoid_: Sticker, clip

**Sound**:
Up to a minute of sound in a message, squashed on purpose on the sender's device: 8,000 samples a second in frames of 20 ms, each frame keeping its bands' loudness and each frequency only as a step up, down or nothing, with what's lost played as noise. Recorded, or cut from a sound file of up to 15 minutes. It is never silent. It plays when pressed, one sound on the page at a time.
_Avoid_: Audio, voice message, voice note, clip

**Call**:
People in a chat seeing and hearing each other, live, started by one of them: at most one a chat, for its participants alone, up to eight of them. In a direct or a group chat it rings for everyone else, for 45 seconds; in a channel it rings for nobody, and shows that it's on for anyone there to join. Between two it's over as soon as either hangs up, any other once everyone has.
_Avoid_: Video chat, meeting, room, conference

**Ringing**:
What a call does for someone who hasn't answered, declined or missed it: on every device of theirs at once, until they do so on one.
_Avoid_: Inviting, dialling

**Note**:
What a call leaves in its chat's history once it's over, as a message from whoever started it: how long it was, or that it was missed. It's news, unread and notified of, only to whoever missed the call: it rang for them, and they neither joined it nor declined it.
_Avoid_: Call log, record

**Light**:
A call's picture as it travels: 128×128 in greys, coarse on purpose, which each screen makes ink for itself.
_Avoid_: Frame, video

**Way**:
What carries two people's packets straight from one's page to the other's. Until there is one, and whenever it's gone, they go through the server, up one's **line** to the call and down the other's.
_Avoid_: Peer connection, tunnel

**Upload**:
A message's picture, movie or sound as its sender's device puts it on the server just before sending the message, under the id the message will have. It's its sender's alone: only their message can take it, which it does as it's stored, and nobody can see it before. One whose message never comes is forgotten within an hour.
_Avoid_: Attachment, draft, blob

**Activity**:
When a chat last received a message. A viewer's chats are listed most recently active first. Opening a chat, or joining or leaving a channel, is not activity.

**Read**:
That a participant other than its sender has read a message, and when they first did. Having a chat open on a visible page reads it up to the newest message its history has shown at the end; scrolled further up, what arrives waits below, unread, until they come back down to it. Reading a message reads every one before it too. Get Info on a message shows its reads, and who has yet to.
_Avoid_: Seen, read receipt (in code)

**Unread**:
How many messages in a chat are news to the viewer after the last one they read or sent there: what others wrote, and the note of a call they missed. Sending a message reads everything before it, having called reads nothing, and joining a chat starts you just before its newest. Counted up to 100. The chat list shows each chat's, and the app's badge shows them all together.
_Avoid_: New (that's the history's button, New messages), badge count (in code)

**Get Info**:
A message's details, as Finder shows a file's: what it holds and how big, where and when it was sent, by whom, and its reads.

**Full screen**:
A message's picture or movie shown as large as the screen allows, in a window of its own, opened by a click or a tap on it; a click or a tap anywhere closes it.
_Avoid_: Lightbox, zoom, preview

**Typing**:
The live notice that a participant is writing a message to a chat, told to its other participants. It lasts a few seconds unless it comes again, and their message ends it. Never stored.
_Avoid_: Composing, presence

**Page**:
A window into a chat's history, returned oldest first: its newest messages, those just before a given one, or the newest of those after one. A history fetches the page before as the viewer reaches its top, 50 at a time.

**Run**:
Messages from one sender, each sent within five minutes of the one before, on one day: the history shows the sender's face and name, and the time, once, with the first.
_Avoid_: Group (that's a kind of chat), thread, cluster

**Not sent**:
A message the viewer sent that the server refused, or that had no answer within its time (a minute, and longer for a big movie), which may mean it never arrived or that its answer was lost: it stays at the foot of its history with Try Again, which sends it once whatever became of the last try. Until then it's on its way, with the wristwatch. Neither outlives the page.
_Avoid_: Failed, error, pending (in UI text)

**New messages**:
What arrived in an open chat while the viewer read further up its history: a count on a button below, which takes them down to it. They're unread too, but the count is only for that window and only from others.
_Avoid_: Unread (that's the chat list's count)

**Feed**:
The live stream of every message posted to any chat the viewer participates in, including the viewer's own messages.

**Link preview**:
The card above a message for the first link in it: the page's site, title, description and a dithered thumbnail, as our server read the page.
_Avoid_: Unfurl, embed

**Chat added**:
The live notice that a chat now includes the viewer without them opening it: someone they invited signed up, or someone added them to a channel. It says who did it.

**Notification**:
What a viewer's device shows, with Msgr open or not, when someone else posts to one of their chats or a chat comes to include them. They're sent by Web Push to every browser where the viewer turned notifications on, except for a chat they're watching.
_Avoid_: Alert (that's the beep and the tab's count of what arrived while it was hidden), push (that's how it travels)

**Watching**:
Having a chat open in a visible Msgr window. A chat you're watching doesn't notify you, on any device.
