import { useApolloClient } from '@apollo/client/react';
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import Button from '../../../sacred/components/Button';
import { audio } from '../../browser/audio';
import { declineCall, joinCall } from '../../hooks/go-on-call';
import { useCallCamera } from '../../hooks/use-call-camera';
import type { Ringing } from '../../hooks/use-ringing';
import { useSignedIn } from '../../hooks/use-signed-in';
import { TELEPHONE } from '../dialog-icons';
import { DialogButtons, DialogMessage, MacDialog } from '../MacDialog';
import { MacCheckbox } from '../MacCheckbox';
import { PixelText } from '../PixelText';
import styles from './IncomingCall.module.css';

/** How often it rings. */
const RINGS_MS = 3000;

/**
 * Someone's calling. It comes over whatever is on screen, dialogs too, but
 * takes neither the keyboard nor the page: whoever is writing goes on
 * writing, and their Return doesn't answer. It rings as long as the alert
 * sound is on, and never in another call.
 */
export function IncomingCall({ ringing }: { ringing: Ringing }) {
  const { callId, chatId, title, by, group } = ringing;
  const client = useApolloClient();
  const navigate = useNavigate();
  const { alertSound } = useSignedIn();
  const { camera, setCamera } = useCallCamera();

  const aloud = alertSound.on;
  useEffect(() => {
    if (!aloud) return;
    const ring = () => audio.beep('ring');
    ring();
    const timer = setInterval(ring, RINGS_MS);
    return () => clearInterval(timer);
  }, [aloud, callId]);

  return (
    <div className={styles.over} role="alert">
      <MacDialog title="Call">
        <DialogMessage icon={TELEPHONE}>
          <p>
            <PixelText text={by.name} /> is calling
            {group && (
              <>
                {' '}
                everyone in <PixelText text={title} />
              </>
            )}
            .
          </p>
          <br />
          <MacCheckbox checked={camera} onChange={setCamera}>
            Use my camera
          </MacCheckbox>
        </DialogMessage>
        <DialogButtons>
          <Button
            theme="SECONDARY"
            onClick={() => void declineCall(client, callId)}
          >
            Decline
          </Button>
          <Button
            onClick={() => {
              void joinCall(client, chatId, callId, camera);
              navigate(`/${chatId}`);
            }}
          >
            Answer
          </Button>
        </DialogButtons>
      </MacDialog>
    </div>
  );
}
