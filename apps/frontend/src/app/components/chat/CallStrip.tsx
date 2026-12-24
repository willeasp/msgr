import { useApolloClient } from '@apollo/client/react';
import { useEffect } from 'react';
import Button from '../../../sacred/components/Button';
import { showCall, useCall } from '../../hooks/use-call';
import { useCallCamera } from '../../hooks/use-call-camera';
import { PHONE } from '../icons';
import { PixelIcon } from '../PixelIcon';
import styles from './CallStrip.module.css';

/** What going on a call takes, loaded with the first one rather than with the app. */
const goingOn = () => import('../../hooks/go-on-call');

/** Under a chat's title while a call is on in it: how many are in it, and the way in. */
export function CallStrip({
  chatId,
  call,
}: {
  chatId: string;
  call: { readonly id: string; readonly people: readonly unknown[] };
}) {
  const client = useApolloClient();
  const current = useCall();
  const { camera } = useCallCamera();
  // Here before it's pressed: phones let a page make sound only from the press itself.
  useEffect(() => void goingOn().catch(() => undefined), []);
  const ours = current?.joined?.callId === call.id && !current.over;
  if (ours && current.shown) return null;
  const count = call.people.length;

  return (
    <div className={styles.strip} role="group" aria-label="Call">
      <PixelIcon bitmap={PHONE} scale={1} />
      <span className={styles.words}>
        {ours
          ? 'You’re in a call here.'
          : `A call is on: ${count} ${count === 1 ? 'person' : 'people'}.`}
      </span>
      <Button
        theme="SECONDARY"
        onClick={() => {
          if (ours) showCall(true);
          else {
            void goingOn()
              .then((m) => m.joinCall(client, chatId, call.id, camera))
              .catch(() => undefined);
          }
        }}
      >
        {ours ? 'Return' : 'Join'}
      </Button>
    </div>
  );
}
