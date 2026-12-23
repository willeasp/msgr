import { useApolloClient, useQuery } from '@apollo/client/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CallState, OnCall, Person } from '../../../lib/call';
import {
  costWords,
  fitting,
  layoutFor,
  needsReading,
  overWords,
  waitingWords,
  type Ending,
} from '../../../lib/call-words';
import { fullSize, type Size } from '../../../lib/full-size';
import { lasted } from '../../../lib/time';
import Button from '../../../sacred/components/Button';
import { GET_CHAT_DATA } from '../../data/chats';
import { film, mute, startCall } from '../../hooks/go-on-call';
import {
  leaveCall,
  showCall,
  useCallState,
  type CurrentCall,
} from '../../hooks/use-call';
import { useDragged } from '../../hooks/use-dragged';
import { useElapsed } from '../../hooks/use-elapsed';
import { usePhone } from '../../hooks/use-phone';
import { useSignedIn } from '../../hooks/use-signed-in';
import { TELEPHONE } from '../dialog-icons';
import { DialogButtons, DialogMessage } from '../MacDialog';
import { MacWindow } from '../MacWindow';
import { Wristwatch } from '../Wristwatch';
import { CallPicture } from './CallPicture';
import styles from './CallWindow.module.css';

/** Pixels between two pictures. */
const GAP = 9;
/** How long a call that's over says why, when there's nothing to do about it. */
const SAID_MS = 3000;

/**
 * The call, in a window of its own over whatever view is on screen
 * (`SignedIn` keeps it): everyone else, large, and beside them the viewer's
 * own picture and the call's controls. On a desktop it's dragged by its
 * title bar, twice as large by its zoom box, and closing it hangs up; on a
 * phone it fills the screen, and Back puts it away, the call going on.
 */
export function CallWindow({ call }: { call: CurrentCall }) {
  const { chatId, engine, over } = call;
  const isPhone = usePhone();
  const { data } = useQuery(GET_CHAT_DATA, { variables: { chatId } });
  const state = useCallState(engine);
  const [zoomed, setZoomed] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  useDragged(frame, !isPhone);
  // Whoever pressed Call or Answer goes on from here.
  useEffect(() => frame.current?.focus({ preventScroll: true }), []);

  const title = data?.chat?.title ?? 'Call';
  return (
    <div
      ref={frame}
      tabIndex={-1}
      className={isPhone ? styles.phone : styles.desktop}
      data-zoomed={zoomed || undefined}
    >
      <MacWindow
        title={title}
        onClose={() => (isPhone && !over ? showCall(false) : leaveCall())}
        status={
          !isPhone &&
          !over && (
            <button
              type="button"
              className={styles.zoom}
              aria-label={zoomed ? 'Smaller' : 'Larger'}
              onClick={() => setZoomed(!zoomed)}
            />
          )
        }
        info={<CallInfo engine={engine} state={state} over={over} />}
        fill={isPhone}
      >
        {over ? (
          <CallOver chatId={chatId} over={over} camera={call.camera} />
        ) : (
          <div className={styles.call}>
            <Others
              engine={engine}
              people={state?.people ?? []}
              known={data?.chat?.participants ?? []}
              zoomed={zoomed}
            />
            <Ours call={call} />
          </div>
        )}
      </MacWindow>
    </div>
  );
}

/** Under the title: what the call waits for, or how long it has been; and what it costs. */
function CallInfo({
  engine,
  state,
  over,
}: {
  engine: OnCall | null;
  state: CallState | null;
  over: Ending | null;
}) {
  // Each second, with what it costs.
  const elapsed = useElapsed(over ? null : state?.since ?? null);
  const waiting = over ? null : waitingWords(state);
  return (
    <>
      <span role="status" className={styles.waiting}>
        {waiting && (
          <>
            <Wristwatch />
            {waiting}
          </>
        )}
        {over && 'Call over'}
      </span>
      {elapsed !== null && (
        <span className={styles.figures}>
          <span>{lasted(elapsed)}</span>
          {engine && <span>{costWords(engine.cost())}</span>}
        </span>
      )}
    </>
  );
}

/** Someone in the chat, for their name and face. */
type Known = React.ComponentProps<typeof CallPicture>['person'];

/** Everyone else in the call; while nobody is, whom it's for. */
function Others({
  engine,
  people,
  known,
  zoomed,
}: {
  engine: OnCall | null;
  people: readonly Person[];
  known: readonly Known[];
  zoomed: boolean;
}) {
  const isPhone = usePhone();
  const { viewer } = useSignedIn();
  const room = useRef<HTMLDivElement>(null);
  const space = useRoom(room, isPhone);
  const count = Math.max(1, people.length);
  const layout = layoutFor(count);
  const fit = fitting(count, space, GAP);
  const across = isPhone ? fit.across : layout.across;
  const size = isPhone
    ? fullSize(SQUARE, { width: fit.size, height: fit.size }, pixelRatio())
        .width
    : layout.side * (zoomed ? 2 : 1);
  const dots = size > 160 ? 256 : 128;
  const theirs = (id: string): Known =>
    known.find((person) => person.id === id) ?? { id, name: 'Someone' };
  const awaited = known.filter(({ id }) => id !== viewer.id);

  return (
    <div ref={room} className={styles.others} aria-label="In this call">
      <div
        className={styles.grid}
        style={{
          gridTemplateColumns: `repeat(${across}, ${size}px)`,
          gap: `${GAP}px`,
        }}
      >
        {people.map((person) => (
          <CallPicture
            key={person.seat}
            engine={engine}
            whose={person.seat}
            person={theirs(person.userId)}
            size={size}
            dots={dots}
            camera={person.camera}
            muted={person.muted}
            waiting={!person.here}
            named={count > 1}
          />
        ))}
        {people.length === 0 && (
          <div
            className={styles.awaited}
            style={{ width: `${size}px`, height: `${size}px` }}
          >
            {awaited.slice(0, 4).map((person) => (
              <CallPicture
                key={person.id}
                engine={null}
                whose={-1}
                person={person}
                size={awaited.length > 1 ? Math.floor(size / 2) - GAP : size}
                dots={128}
                camera={false}
                muted={false}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const SQUARE = { width: 256, height: 256 };
const pixelRatio = () => window.devicePixelRatio || 1;

/** An element's size, as it changes, while `active`. */
function useRoom(
  ref: React.RefObject<HTMLElement | null>,
  active: boolean
): Size {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !active) return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = element;
      const next = { width: width - 2 * GAP, height: height - 2 * GAP };
      setSize((was) =>
        was.width === next.width && was.height === next.height ? was : next
      );
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, [ref, active]);
  return size;
}

/** The viewer's own picture, and what they can do. */
function Ours({ call }: { call: CurrentCall }) {
  const { engine, muted, camera, facing, unheard, unseen } = call;
  const { viewer } = useSignedIn();
  const isPhone = usePhone();
  return (
    <div className={styles.ours}>
      <CallPicture
        engine={engine}
        whose="mine"
        person={viewer}
        size={128}
        dots={128}
        camera={camera}
        muted={muted}
      />
      <div className={styles.controls}>
        <Button
          theme="SECONDARY"
          aria-pressed={muted}
          onClick={() => mute(!muted)}
          disabled={unheard}
        >
          Mute
        </Button>
        <Button
          theme="SECONDARY"
          aria-pressed={camera}
          onClick={() => film(!camera, facing)}
        >
          Camera
        </Button>
        {isPhone && camera && (
          <Button
            theme="SECONDARY"
            onClick={() =>
              film(true, facing === 'user' ? 'environment' : 'user')
            }
          >
            Flip
          </Button>
        )}
        <Button onClick={leaveCall}>Hang Up</Button>
      </div>
      {(unheard || unseen) && (
        <p role="alert" className={styles.problem}>
          {unheard
            ? 'Nobody hears you: Msgr can’t use the microphone.'
            : 'Msgr can’t use the camera.'}
        </p>
      )}
    </div>
  );
}

/** Why the call is over: gone by itself once it's been said, unless something may be done about it. */
function CallOver({
  chatId,
  over,
  camera,
}: {
  chatId: string;
  over: Ending;
  camera: boolean;
}) {
  const client = useApolloClient();
  const stays = needsReading(over);
  useEffect(() => {
    if (stays) return;
    const timer = setTimeout(leaveCall, SAID_MS);
    return () => clearTimeout(timer);
  }, [stays]);
  const again = over === 'lost' || over === 'failed' || over === 'unanswered';

  return (
    <div className={styles.over}>
      <DialogMessage icon={TELEPHONE}>
        <p role="alert">{overWords(over)}</p>
      </DialogMessage>
      <DialogButtons>
        {again && (
          <Button
            theme="SECONDARY"
            onClick={() => void startCall(client, chatId, camera)}
          >
            Call Again
          </Button>
        )}
        <Button onClick={leaveCall}>OK</Button>
      </DialogButtons>
    </div>
  );
}
