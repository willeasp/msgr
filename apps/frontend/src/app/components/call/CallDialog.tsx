import { useApolloClient, useQuery } from '@apollo/client/react';
import Button from '../../../sacred/components/Button';
import { useModals } from '../../../sacred/components/page/ModalContext';
import { useHotkeys } from '../../../sacred/modules/hotkeys';
import { ChatKind } from '../../../lib/__generated__/graphql';
import { GET_CHAT_DATA } from '../../data/chats';
import { startCall } from '../../hooks/go-on-call';
import { useCallCamera } from '../../hooks/use-call-camera';
import { TELEPHONE } from '../dialog-icons';
import { DialogButtons, DialogMessage, MacDialog } from '../MacDialog';
import { MacCheckbox } from '../MacCheckbox';
import { Muted } from '../Muted';
import { PixelText } from '../PixelText';

/** Asks before it rings anywhere: whom it calls, and whether they'll be seen. */
export function CallDialog({ chatId }: { chatId: string }) {
  const { close } = useModals();
  const client = useApolloClient();
  const { data } = useQuery(GET_CHAT_DATA, { variables: { chatId } });
  const { camera, setCamera } = useCallCamera();
  useHotkeys('Escape', () => close(), { enableOnFormTags: true });
  const chat = data?.chat;

  return (
    <MacDialog title="Call" modal>
      <DialogMessage icon={TELEPHONE}>
        <p>
          {chat?.kind === ChatKind.Channel ? (
            <>
              Start a call in <PixelText text={chat.title} />? It rings for
              nobody; anyone in it can join.
            </>
          ) : chat?.kind === ChatKind.Group ? (
            <>
              Call everyone in <PixelText text={chat.title} />?
            </>
          ) : (
            <>
              Call <PixelText text={chat?.title ?? '…'} />?
            </>
          )}
        </p>
        <br />
        <MacCheckbox checked={camera} onChange={setCamera}>
          Use my camera
        </MacCheckbox>
        <br />
        <br />
        <Muted>
          Seen in black and white, for less than it takes to load most pages.
        </Muted>
      </DialogMessage>
      <DialogButtons>
        <Button theme="SECONDARY" onClick={() => close()}>
          Cancel
        </Button>
        <Button
          autoFocus
          onClick={() => {
            // Inside the click, which phones want before they make a sound.
            void startCall(client, chatId, camera);
            close();
          }}
        >
          Call
        </Button>
      </DialogButtons>
    </MacDialog>
  );
}
