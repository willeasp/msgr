import { useCall } from '../hooks/use-call';
import { useRinging } from '../hooks/use-ringing';
import { CallWindow, IncomingCall } from './dialogs';

/**
 * The call the viewer is in, and any that rings for them, over whatever view
 * is on screen. `SignedIn` keeps it, so a call lasts as long as they're
 * signed in, and it alone renders when one begins.
 */
export function Calls() {
  const call = useCall();
  const ringing = useRinging();
  // One they're already answering, from here, no longer rings.
  const calling = ringing && ringing.callId !== call?.callId ? ringing : null;
  return (
    <>
      {call?.shown && <CallWindow call={call} />}
      {calling && <IncomingCall ringing={calling} />}
    </>
  );
}
