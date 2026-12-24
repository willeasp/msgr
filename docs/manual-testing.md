# Manual testing

A walk through everything Msgr does, to try the experience by hand. Each item
says what to do and what you should see.

The rules underneath have automated tests: the API's invites, throttling,
channels, sessions and security headers, and the app's pure logic in
`apps/frontend/src/lib`. Browser tests (`apps/e2e`, run with `npm run e2e`)
check many of these flows on screen too. This is the whole walk, by hand,
including what they can't show: real phones, delivered notifications and how it
all feels.

## Setup

- [ ] Run `npm run db:start` (keep it running) and `npm run dev`. The app is at
      http://localhost:4200.
- [ ] Run `npm run db:seed` for the sample chats, including `#general`. It
      deletes all chats and messages and recreates the sample ones, but keeps
      accounts. To sign in as one, give its email; the code is printed
      where `npm run dev` runs.
- [ ] To be two people at once, use a normal window and a private/incognito
      window (they have separate cookies): `test@example.com` in one,
      `alice@example.com` in the other.

## 1. Look and feel

- [ ] **Login page:** dotted grey desktop, rounded black screen corners, a live
      clock top right. The "Welcome to Msgr." dialog opens with a quick stepped
      zoom.
- [ ] **View menu:** switch Light/Dark and try a few tints; the current choice
      has a ✓. Reload: the choice sticks, with no flash of the wrong theme.
- [ ] **About:** click the speech-bubble logo top left. An About box appears;
      OK or Esc closes it.
- [ ] **Narrow window** (under 760px wide, or DevTools device mode): one window
      at a time. Opening a chat fills the screen; the < at the top left of its
      title bar goes back to the list, and the (i) at the right lists its
      people, with Add People… in a channel. The Chats window's New… offers
      New Chat…, New Channel… and Join Channel….
- [ ] _Optional:_ with macOS's Reduce Motion on, dialogs open without the zoom
      and the cursor stops blinking.

- [ ] **Home Screen (iPhone or Android):** add Msgr to the Home Screen and open
      it. The menu bar sits below the status bar, which takes the theme's paper
      (white, black or a tint), and the desktop runs under the home indicator.
- [ ] **The keyboard (iPhone and Android):** open a chat and tap the message
      box. The keyboard comes up under the composer: the menu bar and the
      chat's title stay at the top, nothing slides off the screen, and the
      latest message stays in view. Close the keyboard: the screen fills out
      again. Pinch to zoom still magnifies.
- [ ] **Offline:** open Msgr once, turn on Airplane Mode and open it again. The
      desktop appears at once with "No connection"; you're not sent to the login
      page. Turn Airplane Mode off and your chats appear.
- [ ] **Updates:** with Msgr open, deploy a new version and come back to it.
      Special → Restart to Update appears and loads the new version.

## 2. Signing in and out

- [ ] **A code signs you in:** open http://localhost:4200/, which sends you to
      the login page. Give Test User's email and press Return. The code is
      printed where `npm run dev` runs; typing its last digit signs you in,
      with nothing to press.
- [ ] **Wrong code:** any other six digits say "That code is wrong or too
      old", and the field is empty for another try. After five, not even the
      right one works, until New Code sends another.
- [ ] **Back** returns to your email, to be put right.
- [ ] **Reading the mail on the same phone** (deployed, from the Home Screen):
      ask for a code, switch to the mail app and back. Msgr still asks for the
      code, even if it had to start again. See whether the keyboard offers to
      fill it in.
- [ ] **In the inbox, not the spam** (deployed): with Gmail, iCloud and Outlook.
- [ ] **Throttling:** ask for a seventh code for one email. "Too many attempts.
      Wait a while and try again." It clears after four hours, or an API restart
      once those codes are 15 minutes old.
- [ ] **No stale user:** File → Log Out, then sign in as Alice. The menu bar and
      chat list show Alice's name and chats, not Test User's.
- [ ] **Sessions last:** close the browser and reopen it. You're still signed in
      (sessions last 30 days).
- [ ] **No token in storage:** in DevTools → Application, Local Storage has no
      token; Cookies have `token`, marked HttpOnly.

## 3. Invites and sign-up

- [ ] **Make an invite:** File → Invite a Friend… shows a link and an expiry date
      a week out. Copy Link changes to "Copied"; on a phone, Share… opens the
      phone's own sheet.
- [ ] **Email an invite:** in the same dialog, give an email nobody here has and
      press Send. The mail (printed where the API runs) is from you by name and
      has a link of its own. Opened in a private window, it has that email filled
      in and locked; a name and the code sent there let them in. An email someone
      here has is refused, by their name.
- [ ] **Join:** open the link in a fresh private window and you see "You're
      invited." Give a new name and email, then the code sent there. You land in
      a chat with whoever invited you, signed in as the new person.
- [ ] **The inviter hears about it:** in the inviter's window, the newcomer's
      chat appears at the top of the list, with a beep and a desktop
      notification: "<name> joined Msgr".
- [ ] **Back on your link:** as the newcomer, open the same link again. You're
      back in your chats, not on the form.
- [ ] **Spent link:** open the same link in a fresh private window. Straight
      away, with no form: "This invite has been used or has expired." Sign In
      goes to the login page.
- [ ] **Made-up link:** go to `localhost:4200/invite/whatever`. Same message.
- [ ] **Already joined:** with a fresh invite, join as `alice@example.com`. You're
      signed in as Alice, and the same invite still works for someone new.
- [ ] **First invite from the command line:** `npm run invite` prints a working
      link.
- [ ] **Sign-in link:** with `ADMIN_EMAILS=test@example.com` in `apps/api/.env`,
      sign in as Test User and pick Special → Send a Sign-In Link…. Find Bob and
      copy the link, then do it again: only the newer link works, and the first
      says it "has been used or has expired". In a private window the newer one
      greets Bob; press Sign In and you're in as him, and
      signed out wherever he was signed in before. Opened again, the link has
      been used. Nobody but an admin has the item.
- [ ] **Sharing the link from a phone (iPhone and Android):** on the phone, open
      the deployed address (Share… needs `https`), signed in as one of its
      admins, and make a sign-in link for yourself. Tap Share…: the phone's own
      sheet opens with the link. Close it without sending: the dialog is still
      there, with no error. Tap Share… again, send the link to yourself and
      open it from there: it greets you by name. Don't press Sign In. Whoever
      has that link can enter your account, so finish by making yourself one
      more, unsent, which ends it.
- [ ] **Change an email:** as Test User, pick Special → Change an Email…, find
      Charlie and type `charlie.brown@example.com`. Signing in with it works, and
      with `charlie@example.com` no mail is sent. An email someone else has is
      refused. Nobody but an admin has the item.
- [ ] **From the command line:** `npm run sign-in-link -- bob@example.com`
      prints a working link.

## 4. Direct chats

- [ ] **New chat:** Control+K or File → New Chat…. Type 2+ letters of a name or
      email, press ↓ to reach the results and Return to open the chat.
- [ ] **Self chat:** in New Chat…, search for your own name. You're in the
      results, marked "(You)"; choose yourself and a chat for your own notes
      opens. Write in it: it's never unread and never notifies, and Get Info on
      the message says "Your notes".
- [ ] **Closing the dialog:** Esc, Cancel and clicking outside all close it; the
      page behind is dimmed with a dot pattern while it's open.
- [ ] **Existing chat:** starting a chat with someone you already have, or with
      yourself again, reopens that chat; it doesn't create a second one.
- [ ] **Shortcut while typing:** Control+K also works from inside the message
      box.

## 5. Messaging (use both windows)

- [ ] **Get Info on a phone:** scroll the history with a finger starting on a
      message, and tap a message: nothing opens. Hold a finger on one: it
      inverts, and after half a second Get Info opens. No text selection or
      callout menu appears. With a mouse, a click opens it as before.
- [ ] **Full screen:** tap a picture: it opens full screen, in a window with
      Back, the desktop's pattern around it, clear of the notch and the home
      indicator. Turn the phone sideways: as wide as a desktop, it shows the
      picture as large as fits in a window on the pattern, clear of the
      notch. Tap anywhere, or the close box (Back, upright), to close it. Hold a finger on the picture
      instead: Get Info opens, not the picture. A movie keeps looping full
      screen (and stands still with Reduce Motion on). With a mouse, a click
      on a picture opens it in a window on the desktop; a click on its
      words still opens Get Info.
- [ ] **Return sends; Shift+Return adds a line.** A long message wraps; the box
      grows to 8 lines, then scrolls. Blank messages don't send.
- [ ] **Editing:** the box draws its own text and block cursor over the real
      field, so check it edits like any other. Put the cursor mid-text and type
      a few letters; they stay where you typed. Select a word (double-click, or
      long press on a phone, dragging the handles) and type over it; the
      selection shows inverted, with no block cursor. Select all and delete,
      by keys and by the browser's Edit menu. With Windows High Contrast (or
      Chrome's forced colours emulation), the text shows once, not twice.
      On a phone, dictate a sentence and take an autocorrect suggestion; the
      drawn text follows. The same goes for the login form's fields.
- [ ] **Live:** Alice's message appears instantly in Test User's chat, which
      jumps to the top of the list with the new preview.
- [ ] **Bubbles:** yours are black and on the right; theirs are outlined on the
      left. A name and the time of day come with the first of each run (one
      sender, each within five minutes of the last), and each day opens with
      its name on a ruled line.
- [ ] **Sending on a phone:** send a message and, before it shows its time,
      turn on Airplane Mode. Within a minute it says "Not Sent." with Try
      Again, and the chat's title line says "Reconnecting…". Turn Airplane
      Mode off: "Reconnecting…" goes; Try Again sends it, and the other
      person sees it once, even if the first try had reached the server.
      Send a picture, a movie and a sound the same way: each shows at once,
      from the phone, before it's sent.
- [ ] **A long history on an iPhone** (Safari has no scroll anchoring of its
      own; the app keeps the place itself, and Chromium can't show Safari's
      momentum): in a chat of more than 50 messages, flick up to the top. The
      wristwatch shows while the page before comes, and when it arrives, the
      line you were reading stays put, even if the flick is still gliding.
      Up there, have the other person write: nothing moves, "1 New Message"
      shows below, and the chat list counts it unread until you tap the
      button, which takes you down to it. A message you send from the box
      takes you down too; one sent from your other device doesn't.
- [ ] **Closed chats stay current:** with a chat _closed_, have the other person
      write in it. Opening it shows the new message.
- [ ] **New chat:** a brand-new chat says "No messages yet. Say hello."
- [ ] **Links:** a link in a message is underlined in the bubble's colour and
      opens in a new tab. The first link gets a card above the bubble: the
      site, the title, two lines of description and the page's picture
      dithered to 64×64 (a document icon without one). Try a Wikipedia article
      and a GitHub page; a page that can't be previewed just stays a link.
- [ ] **Pixel emoji:** emoji in messages, the chat list, names and window
      titles are black-and-white pixel art in the text's colour, white in your
      own bubbles and in the theme's ink in Dark and the tints. A message of one
      to three emoji shows them big. Copying a message gives the real emoji.
- [ ] **Attach:** the button beside Send opens a menu of Picture…, Movie…,
      Sound…, GIF… (only with `GIPHY_API_KEY` set) and Draw…, above it, by
      mouse, touch or keyboard (arrows, Return, Esc).
- [ ] **Drawing:** Attach → Draw… opens "Drawing for _chat_". Try each tool: the pencil
      (starting on black, it draws white), the brush and the paint bucket in a
      few patterns, and the eraser. Undo (⌘Z or Ctrl+Z) steps back through
      strokes, fills and Clear. Attach is greyed out while the canvas is blank.
- [ ] **Sending a picture:** Attach puts it above the message box; click it to
      paint on it again, or Remove it. Send it alone and with text: it arrives
      live in the other window, the chat list previews a picture alone as
      "Picture", and a notification says "Sent a picture."
- [ ] **Photos:** Attach → Picture… a big landscape photo, a portrait one and a PNG with
      transparency; paste one; drop one on the conversation. Each arrives
      dithered at its own shape, at most 320 pixels a side. A file that isn't a
      picture the browser can open says so.
- [ ] **Movies:** Attach → Movie… a phone video, landscape, portrait and square, and
      one longer than ten minutes, which is refused. The timeline shows the
      whole video; drag the window, and its handles (at most 6 s, at least half
      a second); Play loops the part. Make Movie reads and dithers it, then it
      sits above the message box, looping; click it to draw over it (no paint
      bucket), and what you draw stays over every frame. Sent, it loops in the
      other window like a GIF with nothing to press, at its own shape, 2× (1×
      on a phone), repaints in a new theme, and the chat list says "Movie".
      On an iPhone, try one from the camera roll in Safari.
- [ ] **GIFs** (with a GIPHY key in `apps/api/.env`): Attach → GIF… shows
      what's trending, each still dithered square, four a row (three on a
      phone, at 1×, with no keyboard until Search is tapped). Type "cat": it
      searches once you pause, not for every letter. More GIFs adds the next 24. Pick one: the cover says Fetching, Reading and Dithering frame by
      frame, Stop or Esc stops it with the GIFs still there, and otherwise it
      closes and the movie sits above the message box, looping, to draw on or
      send like any movie (its first 6 s, at most). Without a key, or with a
      wrong one, nothing is offered or "GIPHY can't be reached" shows with Try
      Again. In the browser's network tools, nothing goes to giphy.com: only
      `/graphql` and `/giphy/media?url=…`. On an iPhone, pick one in Safari, in
      Low Power Mode too.
- [ ] **Sounds:** Attach → Sound… then Record: the browser asks for the microphone
      once; speak for a few seconds and Stop (it stops by itself at a
      minute). Choose File… a song (MP3, M4A, and a WAV), and drop one on the
      conversation. The timeline shows the whole of it; drag the window and its
      handles (at most 60 s). Play plays the part squashed, crunchy, exactly as
      it will be sent; Make Sound attaches it above the message box with its
      own Play. Sent, the other window shows Play, the sound's shape and its
      length; Play fills the shape in as it plays and counts up, a click on the
      shape plays from there, and playing another sound stops it. The chat
      list says "Sound", a notification "Sent a sound." On an iPhone, record
      in Safari, and play with the ringer switch both ways: it plays on silent
      too. Play a sound, then Record: it records. Choose File… opens Files,
      where MP3s and M4As can be chosen. Lock the phone or open Msgr from a
      notification, then play a sound: it plays.
- [ ] **Draw on It:** under any picture or movie, opens it in the paint window at its
      size; attaching and sending adds a new message and leaves the original.
- [ ] **Discarding:** Cancel or Esc on a canvas you've drawn on asks "Discard
      this drawing?"; Keep Drawing returns to it.
- [ ] **Drawings and themes:** switch to Dark and a tint; drawings already in
      the chat repaint in the new ink and paper. On a phone they show at 1×,
      and dragging on the canvas draws instead of scrolling.

## 6. Channels

- [ ] **New channel:** File → New Channel… (or New Channel… on the empty
      desktop). Type `Book Club` and you see "Return starts #book-club." Press
      Return and the channel opens.
- [ ] **Add people:** in the channel, File → Add People to Channel… or the Add
      People… button in its info line. Search for Alice and click her: she gets
      a ✓ "In the channel" and the member count goes up. In Alice's window the
      channel appears at the top of her list, with a notification "Test User
      added you to #book-club". Add People… only shows in channels.
- [ ] **Browse:** File → Join Channel… lists channels with member counts and a ✓
      on the ones you've joined. Typing filters the list.
- [ ] **Create:** type `Book Club` and you see "Return starts #book-club." Press
      Return and the channel is created and opened.
- [ ] **Bad name:** `café` or `a/b` shows "Use letters, numbers and dashes, like
      #general".
- [ ] **Join someone else's:** as Alice, click the new channel in the dialog to
      join it. The window's info line shows the member count and names (reopen
      it on the other side to see the update).
- [ ] **Members only:** before joining, Alice sees the channel listed but can't
      read it.
- [ ] **`/join`:** type `/join #random` in any message box. It creates and opens
      the channel instead of sending text. `/join #a/b` shows an inverted error
      line above the box.
- [ ] **Leave:** File → Leave Channel only appears while a channel is open. Use
      it and the channel leaves your list; rejoining brings its history back.
- [ ] **Joins don't reorder:** joining or leaving doesn't bump a channel to the
      top of anyone's list. Only messages do.

## 7. Video calls

Chromium against itself is covered by `apps/e2e` (`calls.spec.ts`); these need
real cameras, ears, phones and networks. Two devices, with headphones on one.

- [ ] **Calling:** in a direct chat, Call… in the info line (or File → Call…).
      The other side rings with a trill every three seconds, on every device
      of theirs at once, and stops on all of them when one answers. You hear
      two soft hums while it rings.
- [ ] **Both ways:** you see each other dithered, about 8 pictures a second,
      your own picture mirrored; voices are crunchy but every word comes
      through, and lips and voice agree. The info line counts up and says some
      5 KB/s, less when one of you sits still or is quiet.
- [ ] **No echo:** without headphones, neither hears themselves back.
- [ ] **Themes:** in Dark and a tint the pictures repaint in their colours.
- [ ] **Mute, Camera, Flip:** the other side sees a struck-through microphone,
      or your face in place of the picture; the camera's light goes out with
      Camera. On a phone, Flip looks the other way.
- [ ] **iPhone, in Safari and from the Home Screen:** answer from the lock
      screen's notification; sound plays from the speaker, ringer switch
      either way. Play a sound in the chat and record one after the call: both
      work.
- [ ] **Away and back:** switch apps for ten seconds, or lock the phone. The
      other side says Connecting…; coming back, it goes on.
- [ ] **Networks:** start on Wi-Fi and walk out of it. It says Reconnecting…,
      and goes on over the phone's own network within a few seconds. Call
      between Wi-Fi and a phone's network, and between two phones' networks.
- [ ] **In your ear:** answer with Bluetooth headphones on, and take them off.
- [ ] **A phone call meanwhile:** answer it, hang up, and Msgr's call goes on,
      or says why it's over.
- [ ] **Groups:** three or more in a group chat, each on their own device. One
      speaking gets a heavy frame, and nobody's voice breaks up when two do.

## 8. Notifications and alerts

- [ ] **The offer:** in a fresh browser profile, sign in. A dialog offers
      notifications. Not Now closes it, and it doesn't come back after a
      reload. Special → Notifications turns them on; the browser asks, and the
      item gets a ✓. (On macOS the browser itself may also need permission in
      System Settings → Notifications.)
- [ ] **Blocked:** block notifications for the site and try turning them on. A
      dialog explains where to allow them, on a computer and on phones.
- [ ] **Closed:** with notifications on for Test User, close every Msgr tab and
      have Alice write. A direct message shows "Alice Johnson" with the text; a
      channel message shows "Alice Johnson in #general". Clicking it opens
      Msgr at that chat.
- [ ] **No noise:** your own messages, and messages in the chat you have open
      in front, give no notification on any of your devices. Switch tabs and
      they notify again.
- [ ] **Android (Chrome):** open the deployed address, sign in, and Turn On in
      the offer. Lock the phone and have someone write. The notification
      arrives, and tapping it opens the chat.
- [ ] **iPhone (iOS 16.4+):** in Safari, the offer explains Add to Home Screen.
      Do that, open Msgr from the Home Screen, sign in, and Turn On. Lock the
      phone and have someone write. The notification arrives. With the chat
      open in front, messages there don't notify.
- [ ] **Log out:** log out on a device with notifications on, and have someone
      write. Nothing arrives there.
- [ ] **Sound:** Special → Alert Sound is on by default, and turning it on plays
      the beep. Incoming alerts beep too, once you've clicked or typed in the
      page (browsers mute audio until then).
- [ ] **Tab count:** switch to another tab and have Alice send two messages. The
      tab title becomes "(2) Msgr" and resets when you come back.

## 9. Keyboard

- [ ] **Tab** moves through the controls with a visible dashed focus outline.
- [ ] **Menus:** ↑↓ to move, Return to choose, Esc to close.
- [ ] **Dialogs from menus:** a dialog opened from a menu (Join Channel…, New
      Chat…) has its text field focused, so you can type straight away.

## 10. Optional: the production container

This runs it the way Render will: one address, migrations on startup,
security headers.

```bash
docker run -d --name msgr-pg -e POSTGRES_PASSWORD=postgres -p 55432:5432 postgres:18-alpine
docker build -t msgr .
docker run --rm -p 8080:4000 \
  -e DATABASE_URL=postgresql://postgres:postgres@host.docker.internal:55432/postgres \
  -e JWT_SECRET="$(openssl rand -base64 32)" -e CORS_ORIGIN=http://localhost:8080 \
  -e RESEND_API_KEY='<a key>' -e MAIL_FROM='<an address at its domain>' msgr
# in another terminal:
DATABASE_URL=postgresql://postgres:postgres@localhost:55432/postgres CORS_ORIGIN=http://localhost:8080 npm run invite
```

- [ ] **Empty start:** open the printed link on http://localhost:8080 and
      join; the code comes by real mail. The database starts empty, so this is
      your first account.
- [ ] **Headers:** `curl -I http://localhost:8080` shows
      `Content-Security-Policy`, `X-Frame-Options: DENY` and
      `X-Content-Type-Options: nosniff`, and no `X-Powered-By`.
- [ ] **Compression:** `curl -sI -H 'Accept-Encoding: br' http://localhost:8080/`
      shows `Content-Encoding: br`.
- [ ] **Health:** `curl -i http://localhost:8080/healthz` answers 204.
- [ ] **Cleanup:** `docker rm -f msgr-pg` when you're done.

Invites expiring after 7 days, and codes being stored only as hashes, aren't
practical to check by hand; the automated tests cover them.
