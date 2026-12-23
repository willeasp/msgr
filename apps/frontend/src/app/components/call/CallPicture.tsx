import { useRef } from 'react';
import type { OnCall, Whose } from '../../../lib/call';
import { useCallPicture } from '../../hooks/use-call-picture';
import { useFace, type Person } from '../Face';
import { MUTED } from '../icons';
import { PixelIcon } from '../PixelIcon';
import { PixelText } from '../PixelText';
import { Wristwatch } from '../Wristwatch';
import styles from './CallPicture.module.css';

interface CallPictureProps {
  engine: OnCall | null;
  whose: Whose;
  person: Person & { readonly name: string };
  /** CSS pixels a side. */
  size: number;
  /** Dots a side: 256 where it's shown large. */
  dots: 128 | 256;
  camera: boolean;
  muted: boolean;
  /** Nothing comes from them just now. */
  waiting?: boolean;
  /** Under their picture; not where the window's title says it. */
  named?: boolean;
}

/** Someone in the call: as their camera sees them, or else their face on the desktop's pattern. */
export function CallPicture({
  engine,
  whose,
  person,
  size,
  dots,
  camera,
  muted,
  waiting = false,
  named = false,
}: CallPictureProps) {
  const box = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const face = useFace(person);
  useCallPicture(canvas, box, engine, whose, dots === 256 ? 2 : 1);
  const name = whose === 'mine' ? 'You' : person.name;

  return (
    <figure
      ref={box}
      className={styles.box}
      style={{ width: `${size}px`, height: `${size}px` }}
      aria-label={[
        name,
        muted && 'muted',
        !camera && 'camera off',
        waiting && 'connecting',
      ]
        .filter(Boolean)
        .join(', ')}
      data-mine={whose === 'mine' || undefined}
      data-camera={camera || undefined}
      data-waiting={waiting || undefined}
    >
      <img
        className={styles.face}
        src={face.src}
        alt=""
        data-picture={face.picture || undefined}
      />
      <canvas
        ref={canvas}
        className={styles.canvas}
        width={dots}
        height={dots}
      />
      {(named || muted || waiting) && (
        <figcaption className={styles.caption} aria-hidden="true">
          {waiting && <Wristwatch />}
          {muted && <PixelIcon bitmap={MUTED} scale={1} />}
          {named && (
            <span className={styles.name}>
              <PixelText text={name} />
            </span>
          )}
        </figcaption>
      )}
    </figure>
  );
}
