import { gql } from '../../lib/__generated__';

/*
 * What a person, a message and a chat are made of, wherever they're asked
 * for: each selection is written here once, and an operation names it. So a
 * field shown everywhere is added in one place, and what a send answers, the
 * feed brings and a history holds can't differ. Nothing imports these: the
 * codegen finds them by name.
 */

/** Someone as they're shown: their name and face. */
gql(`
  fragment Face on User {
    id
    name
    avatar {
      width
      height
      url
    }
  }
`);

/** A message as a history shows it. */
gql(`
  fragment HistoryMessage on Message {
    id
    content
    picture {
      width
      height
      url
    }
    movie {
      width
      height
      frames
      url
    }
    sound {
      frames
      url
    }
    createdAt
    sender {
      ...Face
    }
  }
`);

/** What a chat is called, and who is in it. */
gql(`
  fragment ChatHeading on Chat {
    id
    kind
    title
    counterpart {
      ...Face
    }
    participants {
      id
      name
    }
  }
`);

/** A chat as the list shows it, with its newest message. */
gql(`
  fragment ChatRow on Chat {
    ...ChatHeading
    unreadCount
    messages(limit: 1) {
      id
      content
      picture {
        width
      }
      movie {
        frames
      }
      sound {
        frames
      }
      createdAt
    }
  }
`);

/**
 * A message as it reaches the viewer, from the feed or as a send's answer:
 * with enough of its chat that one the list hasn't seen can join it.
 */
gql(`
  fragment ReceivedMessage on Message {
    ...HistoryMessage
    chat {
      ...ChatHeading
    }
  }
`);
