export const typeDefs = /* GraphQL */ `
  "An ISO-8601 timestamp, e.g. 2026-01-31T12:00:00.000Z"
  scalar DateTime

  type User {
    id: ID!
    email: String!
    name: String!
    "Their profile picture, 64×64; null for the default, a pattern made from their id."
    avatar: Picture
  }

  type AuthPayload {
    user: User!
    "Also set as an httpOnly cookie, which authenticates subscriptions too. Clients without cookies pass it as connectionParams.token."
    token: String!
  }

  type SignUpPayload {
    user: User!
    "Also set as an httpOnly cookie, as AuthPayload's is."
    token: String!
    "The direct chat with whoever invited you, already started; null for an account nobody invited."
    chat: Chat
  }

  "A single-use way in for someone new. Share it as <app address>/invite/<code>."
  type Invite {
    code: String!
    expiresAt: DateTime!
  }

  "A single-use way back in for someone who can't get at their email. Share it as <app address>/reset/<code>."
  type SignInLink {
    code: String!
    expiresAt: DateTime!
  }

  input SendCodeInput {
    email: String!
    "For someone new: with an invite, the email needs no account."
    joining: JoiningInput
  }

  input JoiningInput {
    inviteCode: String!
    "Checked already here, so nobody fetches a code to hear their name won't do."
    name: String!
  }

  input SignInInput {
    "What sendCode answered."
    requestId: ID!
    "The eight digits from the email."
    code: String!
  }

  input JoinInput {
    inviteCode: String!
    name: String!
    "What sendCode answered, asked with this invite."
    requestId: ID!
    "The eight digits from the email, which prove whose it is."
    code: String!
  }

  input SignUpInput {
    inviteCode: String!
    name: String!
    email: String!
    password: String!
  }

  enum ChatKind {
    DIRECT
    GROUP
    CHANNEL
  }

  type Chat {
    id: ID!
    kind: ChatKind!
    "A group's own title, a channel's name after a #, or for a direct chat the other participant's name (the viewer's own, in their chat with themselves)."
    title: String!
    participants: [User!]!
    "In a direct chat, the other person, or the viewer in their chat with themselves; null in any other."
    counterpart: User
    "How many messages others sent here after the last one the viewer read or sent."
    unreadCount: Int!
    "Paged back from the newest message; each page is returned oldest first. See Query.messages."
    messages(
      limit: Int
      offset: Int
        @deprecated(
          reason: "Page with before: a history that grows while it's read shifts every offset."
        )
      before: ID
      after: ID
    ): [Message!]!
  }

  enum ChatAddedReason {
    "Someone you invited signed up; this is your new direct chat with them."
    INVITE_ACCEPTED
    "Someone added you to this channel."
    ADDED_TO_CHANNEL
  }

  "A chat that now includes you without you opening it."
  type ChatAdded {
    chat: Chat!
    "Who did it: the person who used your invite, or who added you."
    by: User!
    reason: ChatAddedReason!
  }

  "A channel as the directory lists it: no messages, no members."
  type ChannelListing {
    "The name without its #."
    name: String!
    participantCount: Int!
    "Whether the viewer is in it."
    joined: Boolean!
    "The channel's chat, to open once joined."
    chatId: ID!
  }

  "Text, a picture, a movie or a sound, or text with one of them: at least one of content, picture, movie and sound is set, and never two of picture, movie and sound."
  type Message {
    id: ID!
    "The text; null for a picture, a movie or a sound alone."
    content: String
    "A picture, drawn or dithered from a photo; null without one."
    picture: Picture
    "A movie, dithered from a video and perhaps drawn on; null without one."
    movie: Movie
    "A sound, recorded or picked and squashed; null without one."
    sound: Sound
    sender: User!
    chat: Chat!
    createdAt: DateTime!
    "Everyone but the sender who has read it, whoever read it first first."
    readBy: [MessageRead!]!
  }

  "That someone has read a message, and when they first did."
  type MessageRead {
    reader: User!
    "When they first read it: reading a chat up to a message reads every message before it too."
    at: DateTime!
  }

  "Someone writing a message to one of the viewer's chats. It lasts a few seconds unless it comes again; their message ends it."
  type Typing {
    chatId: ID!
    user: User!
  }

  "A card for a link: what the page says about itself, as our server read it."
  type LinkPreview {
    url: String!
    "The site's name, e.g. Wikipedia."
    site: String!
    title: String!
    description: String
    "The page's picture as a 64×64 black-and-white thumbnail: rows top to bottom, 8 pixels a byte with the leftmost in the high bit, 1 for ink, in base64. Null without one."
    thumbnail: String
  }

  """
  A GIF on GIPHY, to make a movie of on the device and send like any other. Its still and its movie are at this server's addresses: it fetches them from GIPHY, which never sees who asked.
  """
  type Gif {
    id: ID!
    "What GIPHY calls it; may be empty."
    title: String!
    "A still of it to choose it by, about 100 pixels on its short side (GIF, JPEG, PNG or WebP)."
    still: String!
    "It as an MP4, 200 pixels on its short side."
    movie: String!
  }

  "A page of GIFs from GIPHY."
  type GifPage {
    gifs: [Gif!]!
    "Pass as after for the next page; null on the last."
    next: String
  }

  "A black-and-white picture, 1 to 320 pixels a side."
  type Picture {
    width: Int!
    height: Int!
    "Rows top to bottom, each padded to whole bytes, 8 pixels a byte with the leftmost in the high bit, 1 for ink; compressed with raw DEFLATE, in base64."
    bits: String!
      @deprecated(reason: "Fetch url: bytes travel once, and are kept.")
    """
    Where its bytes are: the same bits, raw rather than in base64. On this server, for whoever may see it, and never different, so keep them. Opaque: follow it, don't build one.
    """
    url: String!
  }

  "As Picture: the server checks its bits inflate to exactly its size."
  input PictureInput {
    width: Int!
    height: Int!
    bits: String!
  }

  "A black-and-white movie, 1 to 320 pixels a side and 1 to 48 frames, played at 8 frames a second, looping."
  type Movie {
    width: Int!
    height: Int!
    frames: Int!
    "Its frames, each laid out as a Picture's bits, coded by encodeMovie from @msgr/media, in base64."
    bits: String!
      @deprecated(reason: "Fetch url: bytes travel once, and are kept.")
    """
    Where its bytes are: the same bits, raw rather than in base64. On this server, for whoever may see it, and never different, so keep them. Opaque: follow it, don't build one.
    """
    url: String!
  }

  "As Movie: the server decodes its bits to exactly its size and takes them only if they're exactly how encodeMovie codes those frames, and never a blank one."
  input MovieInput {
    width: Int!
    height: Int!
    frames: Int!
    bits: String!
  }

  "A squashed sound, up to a minute long: frames of 20 ms that overlap by half, so it plays (frames - 1) × 160 samples at 8,000 a second."
  type Sound {
    "2 to 3001."
    frames: Int!
    "Its codes, made by encodeSound from @msgr/media, in base64."
    bits: String!
      @deprecated(reason: "Fetch url: bytes travel once, and are kept.")
    """
    Where its bytes are: the same bits, raw rather than in base64. On this server, for whoever may see it, and never different, so keep them. Opaque: follow it, don't build one.
    """
    url: String!
  }

  "As Sound: the server decodes its bits to exactly its length and takes them only if they're exactly how encodeSound codes what they decode to, and never a silent one."
  input SoundInput {
    frames: Int!
    bits: String!
  }

  "Which part of a message has bytes of its own."
  enum MediaPart {
    PICTURE
    MOVIE
    SOUND
  }

  "Text, a picture, a movie or a sound, or text with one of them."
  input SendMessageInput {
    "Chosen by the sender (a version 4 UUID), so the message they show at once is the one stored, and sending it again returns it rather than posting it twice."
    id: ID
    chatId: ID!
    content: String
    """
    The picture, movie or sound put ahead of the message, raw, to its own address under id: PUT /media/:id/picture?width=&height=, /media/:id/movie?width=&height=&frames= or /media/:id/sound?frames=, which answers 204 once it's checked, or 422 with the reason as text. Needs id.
    """
    uploaded: MediaPart
    picture: PictureInput
      @deprecated(
        reason: "Put it to its address first, and name it in uploaded."
      )
    movie: MovieInput
      @deprecated(
        reason: "Put it to its address first, and name it in uploaded."
      )
    sound: SoundInput
      @deprecated(
        reason: "Put it to its address first, and name it in uploaded."
      )
  }

  "Everything someone shows others of themselves, saved at once."
  input ProfileInput {
    name: String!
    "Exactly 64×64; null for the default."
    avatar: PictureInput
  }

  "Where one browser receives Web Push, from its PushSubscription.toJSON()."
  input PushSubscriptionInput {
    endpoint: String!
    p256dh: String!
    auth: String!
  }

  "What only the server's admins may see."
  type Admin {
    "How full the database is, and with what."
    storage: Storage!
  }

  "The database as Postgres measures it, against the plan's allowance. Sizes are in bytes."
  type Storage {
    "The whole database on disk."
    usedBytes: Float!
    "The plan's allowance (STORAGE_LIMIT_MB); null when none is set."
    limitBytes: Float
    "What's left of the allowance, never below 0; null without one."
    freeBytes: Float
    "Biggest first."
    contents: [StoredContent!]!
    "Biggest first."
    tables: [TableSize!]!
  }

  enum ContentKind {
    "Every message's words."
    TEXT
    PICTURE
    MOVIE
    SOUND
    AVATAR
  }

  "How many there are of one kind of content, and the bytes they're stored in, after compression."
  type StoredContent {
    kind: ContentKind!
    count: Int!
    bytes: Float!
  }

  "A table and everything it takes up: rows, indexes and TOAST."
  type TableSize {
    name: String!
    bytes: Float!
  }

  type Query {
    "The signed-in user, or null."
    me: User
    "Users whose name or email contains the query, the viewer too: their chat with themselves is opened like anyone's."
    users(query: String!): [User!]!
    "The viewer's chats, most recently active first."
    chats: [Chat!]!
    "A chat the viewer is in, or null."
    chat(id: ID!): Chat
    """
    Paged back from the newest message; each page is returned oldest first. With before, the messages just older than that one; with after, the newest of those newer than it, so a page as long as limit may have left a gap. A cursor that isn't one of the chat's messages is not found.
    """
    messages(
      chatId: ID!
      limit: Int
      offset: Int
        @deprecated(
          reason: "Page with before: a history that grows while it's read shifts every offset."
        )
      before: ID
      after: ID
    ): [Message!]!
    "Every channel, by name, joined or not."
    channels: [ChannelListing!]!
    "A message in a chat the viewer is in, or null."
    message(id: ID!): Message
    "A card for the first link in a message the viewer can see, or null."
    linkPreview(messageId: ID!): LinkPreview
    "Whether an invite can still sign someone up. Used, expired and made-up codes all say false. Needs no sign-in."
    inviteRedeemable(code: String!): Boolean!
    "The one email an invite lets in, when it was emailed there. Null if anyone may join with it, or nobody. Needs no sign-in: only who holds the code can ask."
    inviteEmail(code: String!): String
    "Whoever a sign-in link lets back in, so its page can greet them; null for used, replaced, expired and made-up codes alike. Needs no sign-in."
    signInLinkUser(code: String!): User
    passwordResetUser(code: String!): User
      @deprecated(reason: "People sign in without passwords: signInLinkUser.")
    "The key browsers subscribe to Web Push with (VAPID, base64url); null while push is off. Needs no sign-in."
    pushKey: String
    "Whether GIFs can be searched: the server has a key for GIPHY. Needs no sign-in."
    gifsOn: Boolean!
    """
    GIFs on GIPHY for the words (at most 50 characters), or what's trending without any, a page at a time from after. Null while GIFs are off. Fails with SERVICE_UNAVAILABLE while GIPHY can't answer, its hourly allowance spent or down.
    """
    gifs(search: String, after: String): GifPage
    "The admin page, if the viewer is one of the server's admins (ADMIN_EMAILS); null for everyone else, signed in or not."
    admin: Admin
  }

  type Mutation {
    "Emails a code that signs in whoever has an account with the email or, with an invite, lets anyone join. The answer goes back with the code; it's the same whether or not there was anyone to write to. A code lasts 15 minutes and 5 tries."
    sendCode(input: SendCodeInput!): ID!
    "Signs in whoever the code was emailed to. Wrong, used and expired codes all fail alike, with BAD_USER_INPUT."
    signIn(input: SignInInput!): AuthPayload!
    "Spends an invite on a new account for the email the code proves, signs it in, and starts its chat with whoever invited it. Someone who had joined already is signed in, and the invite kept."
    join(input: JoinInput!): SignUpPayload!
    login(email: String!, password: String!): AuthPayload!
      @deprecated(
        reason: "People sign in with a code by email: sendCode, then signIn."
      )
    logout: Boolean!
    "Always refused, saying to reload: it never proved whose the email was."
    signUp(input: SignUpInput!): SignUpPayload!
      @deprecated(
        reason: "People join with a code by email: sendCode, then join."
      )
    "A single-use invite from the viewer, valid for a week."
    createInvite: Invite!
    "Emails someone new an invite from the viewer that only that email can join with. Answers with the address it went to."
    emailInvite(email: String!): String!
    "A single-use way in for someone else, valid for a day, in place of any they had. Null unless the viewer is one of the server's admins, as Query.admin."
    createSignInLink(userId: ID!): SignInLink
    "Gives someone another email, for the codes they sign in with to go to. Null unless the viewer is an admin, as Query.admin."
    changeEmail(userId: ID!, email: String!): User
    "Spends a sign-in link: signs its user in here, and out everywhere else."
    useSignInLink(code: String!): AuthPayload!
    createPasswordReset(userId: ID!): SignInLink
      @deprecated(reason: "People sign in without passwords: createSignInLink.")
    "The password is ignored."
    resetPassword(code: String!, password: String!): AuthPayload!
      @deprecated(reason: "People sign in without passwords: useSignInLink.")
    "The viewer's direct chat with a user, created on first contact; with their own id, their chat with themselves."
    findOrCreateChat(participantId: ID!): Chat!
    sendMessage(input: SendMessageInput!): Message!
    "The viewer has read a chat up to and including this message."
    markRead(messageId: ID!): Boolean!
    "Tells a chat's other participants the viewer is writing to it. Say it again every few seconds while they are."
    typing(chatId: ID!): Boolean!
    "Replaces the viewer's name and picture, and tells everyone who shares a chat with them."
    updateProfile(input: ProfileInput!): User!
    "Joins the channel called name, creating it if nobody has yet."
    joinChannel(name: String!): Chat!
    "Leaves a channel. Direct and group chats cannot be left."
    leaveChannel(chatId: ID!): Boolean!
    "Adds people to a channel the viewer is in; each newcomer is told who added them."
    addToChannel(chatId: ID!, userIds: [ID!]!): Chat!
    "Notifies this browser of the viewer's chats, even with Msgr closed. A browser notifies one user at a time: whoever enabled it last."
    enablePush(subscription: PushSubscriptionInput!): Boolean!
    "Stops notifying this browser, if it was the viewer's."
    disablePush(endpoint: String!): Boolean!
  }

  type Subscription {
    "Every message sent to a chat the viewer is in, including their own."
    messageReceived: Message!
    "Everyone writing to a chat the viewer is in, each time they say so; never the viewer."
    typing: Typing!
    "Every chat that comes to include the viewer without them opening it."
    chatAdded: ChatAdded!
    "Every change to the profile of someone who shares a chat with the viewer, their own included."
    profileChanged: User!
    "Held while a visible page shows this chat, so its messages don't notify the viewer. Never sends anything."
    watching(chatId: ID!): Boolean
  }
`;
