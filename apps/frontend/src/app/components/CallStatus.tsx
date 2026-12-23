import { lasted } from '../../lib/time';
import { showCall, useCall, useCallState } from '../hooks/use-call';
import { useElapsed } from '../hooks/use-elapsed';
import styles from './CallStatus.module.css';
import { PHONE } from './icons';
import { PixelIcon } from './PixelIcon';

/**
 * In the menu bar while the viewer is in a call, on every view: how long it
 * has been. Pressed, it brings the call's window back.
 */
export function CallStatus() {
  const call = useCall();
  const state = useCallState(call?.engine ?? null);
  const elapsed = useElapsed(state?.since ?? null);
  if (!call || call.over) return null;
  return (
    <button
      type="button"
      className={styles.status}
      aria-label="Return to Call"
      onClick={() => showCall(true)}
    >
      <PixelIcon bitmap={PHONE} scale={1} />
      <span>{elapsed === null ? 'Calling…' : lasted(elapsed)}</span>
    </button>
  );
}
