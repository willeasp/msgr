import { useState } from 'react';
import { useQuery } from '@apollo/client/react';
import { isBlank, type Bits, type Frames } from '@msgr/media';
import { GET_CHAT_DATA } from '../../data/chats';
import { ChatKind } from '../../../lib/__generated__/graphql';
import { isBlankMovie, type Drawing } from '../../../lib/movie';
import type { KeptMovie } from '../../../lib/movie-wire';
import type { KeptPicture } from '../../../lib/picture-wire';
import { movies, pictures } from '../../data/media';
import ActionButton from '../../../sacred/components/ActionButton';
import { useModals } from '../../../sacred/components/page/ModalContext';
import { MacWindow, TitleBarButton } from '../MacWindow';
import { MessageInput } from './MessageInput';
import { MessageList } from './MessageList';
import {
  ChatInfoDialog,
  GifDialog,
  PaintDialog,
  SoundDialog,
  TrimDialog,
} from '../dialogs';
import type { Attachment } from '../../../lib/attachment';
import { firstMedia, isSoundFile, isVideo } from '../../../lib/files';
import { CallStrip } from './CallStrip';
import { ChatStatus } from './ChatStatus';
import type { Typists } from '../../hooks/use-typing';
import styles from './ChatWindow.module.css';
import { PixelText } from '../PixelText';
import { useChatOnScreen, useSignedIn } from '../../hooks/use-signed-in';
import { usePhone } from '../../hooks/use-phone';
import { INFO, PHONE } from '../icons';
import { PixelIcon } from '../PixelIcon';

/** The photo decoder, loaded the first time a photo comes, not with the app. */
const pictureDecoder = () => import('../../browser/picture-file');

interface ChatWindowProps {
  chatId: string;
  currentUserId: string | undefined;
  onClose: () => void;
  /** Offers to call everyone in it. */
  onCall?: () => void;
  /** Given for channels, which can take more people. */
  onAddPeople?: () => void;
  /** Who is writing where, for the title bar. */
  typists: Typists;
  /** Opens Get Info on a message, clicked or held. */
  onGetInfo: (messageId: string) => void;
}

/** An open chat: its people up top, the conversation, and the composer. */
export function ChatWindow({
  chatId,
  currentUserId,
  onClose,
  onCall,
  onAddPeople,
  typists,
  onGetInfo,
}: ChatWindowProps) {
  const { data, loading } = useQuery(GET_CHAT_DATA, {
    variables: { chatId },
  });
  const chat = data?.chat;
  const title = chat?.title ?? (loading ? 'Loading…' : 'Chat');
  // While this window is up, its chat's messages neither beep nor notify.
  useChatOnScreen(chatId);
  const { open } = useModals();
  const { gifsOn } = useSignedIn();
  const isPhone = usePhone();
  // The picture, movie or sound going with the next message: drawn,
  // recorded, or made from a file.
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [attachError, setAttachError] = useState<string | null>(null);
  // Each message sent from here takes the history to its newest.
  const [sends, setSends] = useState(0);
  const attach = (next: Attachment) => {
    setAttachment(next);
    setAttachError(null);
  };
  // Only what was sent or removed; anything attached since stays.
  const detach = (sent: Attachment) => {
    setAttachment((now) => (now === sent ? null : now));
    setAttachError(null);
  };
  // Recorded, or from a file picked there or dropped here.
  const makeSound = (file?: File) =>
    open(SoundDialog, {
      title: `Sound for ${title}`,
      file,
      onDone: (codes) => attach({ kind: 'sound', codes }),
    });
  // From GIPHY, made a movie of on this device.
  const findGif = () =>
    open(GifDialog, {
      title: `GIF for ${title}`,
      onDone: (movie) => attach({ kind: 'movie', movie, drawing: null }),
    });
  const attachFile = async (file: File) => {
    if (isSoundFile(file)) {
      makeSound(file);
      return;
    }
    if (isVideo(file)) {
      open(TrimDialog, {
        title: `Movie for ${title}`,
        file,
        onDone: (movie) =>
          isBlankMovie(movie)
            ? setAttachError(
                'That video comes out blank: nothing in it is dark.'
              )
            : attach({ kind: 'movie', movie, drawing: null }),
      });
      return;
    }
    const decoder = await pictureDecoder().catch(() => null);
    const bits = decoder && (await decoder.pictureFromFile(file));
    if (!decoder) {
      setAttachError('Pictures can’t be opened just now. Reload Msgr.');
    } else if (!bits) {
      setAttachError('That file isn’t a picture this browser can open.');
    } else if (isBlank(bits)) {
      setAttachError('That picture comes out blank: nothing in it is dark.');
    } else {
      attach({ kind: 'picture', bits });
    }
  };
  // A blank canvas, or a picture from the chat or the attachment, to draw on.
  const draw = (start?: Bits) =>
    open(PaintDialog, {
      title: `Drawing for ${title}`,
      start,
      done: 'Attach',
      onDone: (bits) => attach({ kind: 'picture', bits }),
    });
  // A movie from the chat or the attachment, to draw over.
  const drawOver = (movie: Frames, drawing: Drawing | null = null) =>
    open(PaintDialog, {
      title: `Drawing for ${title}`,
      movie,
      drawing,
      done: 'Attach',
      onDone: (drawn: Drawing) =>
        attach({ kind: 'movie', movie, drawing: drawn }),
    });
  const edit = (attached: Attachment) => {
    if (attached.kind === 'picture') draw(attached.bits);
    else if (attached.kind === 'movie')
      drawOver(attached.movie, attached.drawing);
  };
  const unreadable = () =>
    setAttachError('That couldn’t be fetched to draw on. Try again.');
  const drawOn = async (picture: KeptPicture) => {
    const bits = await pictures.at(picture);
    if (bits) draw(bits);
    else unreadable();
  };
  const drawOnMovie = async (movie: KeptMovie) => {
    const frames = await movies.at(movie);
    if (frames) drawOver(frames);
    else unreadable();
  };
  const count = chat?.participants.length ?? 0;
  const [one, many] =
    chat?.kind === ChatKind.Channel
      ? ['member', 'members']
      : ['person', 'people'];

  const people = (
    <span>
      {count} {count === 1 ? one : many}
    </span>
  );

  return (
    <MacWindow
      title={title}
      onClose={onClose}
      status={<ChatStatus typists={typists} chatId={chatId} />}
      info={
        chat &&
        // On a phone the names and Add People… are behind Info.
        (isPhone ? (
          people
        ) : (
          <>
            {people}
            <span className={styles.names}>
              <PixelText
                text={chat.participants.map(({ name }) => name).join(', ')}
              />
            </span>
            {onCall && !chat.call && (
              <ActionButton onClick={onCall}>Call…</ActionButton>
            )}
            {onAddPeople && (
              <ActionButton onClick={onAddPeople}>Add People…</ActionButton>
            )}
          </>
        ))
      }
      action={
        chat && (
          <>
            {onCall && !chat.call && (
              <TitleBarButton aria-label="Call…" onClick={onCall}>
                <PixelIcon bitmap={PHONE} scale={1} />
              </TitleBarButton>
            )}
            <TitleBarButton
              aria-label="Info"
              onClick={() => open(ChatInfoDialog, { chatId, onAddPeople })}
            >
              <PixelIcon bitmap={INFO} scale={1} />
            </TitleBarButton>
          </>
        )
      }
      fill
    >
      {chat?.call && <CallStrip chatId={chatId} call={chat.call} />}
      {/* A picture, video or sound dropped anywhere on the chat is attached. */}
      <div
        className={styles.dropZone}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) e.preventDefault();
        }}
        onDrop={(e) => {
          const file = firstMedia(e.dataTransfer.files);
          if (!file) return;
          e.preventDefault();
          void attachFile(file);
        }}
      >
        <MessageList
          chatId={chatId}
          currentUserId={currentUserId}
          sends={sends}
          showNames={!!chat && chat.kind !== ChatKind.Direct}
          onDrawOnIt={drawOn}
          onDrawOnMovie={drawOnMovie}
          onGetInfo={onGetInfo}
        />
        <MessageInput
          chatId={chatId}
          attachment={attachment}
          attachError={attachError}
          onDraw={() => draw()}
          onEdit={edit}
          onSound={() => makeSound()}
          onGif={gifsOn ? findGif : undefined}
          onAttachFile={(file) => void attachFile(file)}
          onDetach={detach}
          onSend={() => setSends((count) => count + 1)}
        />
      </div>
    </MacWindow>
  );
}
