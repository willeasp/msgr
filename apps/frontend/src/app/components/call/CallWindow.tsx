import { useApolloClient, useQuery } from '@apollo/client/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CallState, OnCall, Person } from '../../../lib/call';
import {
  costWords,
  doubled,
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
import { useEachSecond } from '../../hooks/use-each-second';
import { useMediaQuery } from '../../hooks/use-media-query';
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
/** What the window has around the others' pictures, and above it: our own, its bars, the menu bar. */
const AROUND = { width: 180, height: 180 };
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
  const [zooming, setZoomed] = useState(false);
  // Twice as large wherever there's room for all of it.
  const large = doubled(state?.people.length ?? 1, GAP);
  const roomy = useMediaQuery(
    `(min-width: ${large.width + AROUND.width}px) and (min-height: ${
      large.height + AROUND.height
    }px)`
  );
  const zoomed = zooming && roomy;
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
    >
      <MacWindow
        title={title}
        label={`Call: ${title}`}
        onClose={() => (isPhone && !over ? showCall(false) : leaveCall())}
        status={
          !isPhone &&
          !over &&
          roomy && (
            <button
              type="button"
              className={styles.zoom}
              aria-label={zoomed ? 'Smaller' : 'Larger'}
              onClick={() => setZoomed(!zoomed)}
            />
          )
        }
        info={!over && <CallInfo engine={engine} state={state} />}
        fill={isPhone}
        modal={isPhone}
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

/** Under the title: what the call waits for, how long it has been, and what it costs. */
function CallInfo({
  engine,
  state,
}: {
  engine: OnCall | null;
  state: CallState | null;
}) {
  const since = state?.since ?? null;
  const figures = useEachSecond(
    since === null || !engine
      ? null
      : () => ({ elapsed: performance.now() - since, cost: engine.cost() })
  );
  const waiting = waitingWords(state);
  return (
    <>
      <span role="status" className={styles.waiting}>
        {waiting && (
          <>
            <Wristwatch />
            {waiting}
          </>
        )}
      </span>
      {figures && (
        <span className={styles.figures}>
          <span>{lasted(figures.elapsed)}</span>
          <span>{costWords(figures.cost)}</span>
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
  const side = isPhone ? fit.size : layout.side * (zoomed ? 2 : 1);
  const dots = side > 160 ? 256 : 128;
  const size = isPhone ? wholeDots(dots, side) : side;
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

/** The most of `side` that `dots` fill in whole screen pixels each, when that loses little. */
const wholeDots = (dots: number, side: number) =>
  fullSize(
    { width: dots, height: dots },
    { width: side, height: side },
    window.devicePixelRatio || 1
  ).width;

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
          isDisabled={unheard}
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
