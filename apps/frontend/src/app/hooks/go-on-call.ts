import type { ApolloClient } from '@apollo/client';
import type { Showing } from '@msgr/media';
import type { CallSound } from '../../lib/audio';
import { createCall, type OnCall } from '../../lib/call';
import { isRinging, type Ending } from '../../lib/call-words';
import { audio } from '../browser/audio';
import { keepAwake } from '../browser/awake';
import { openCallSound } from '../browser/call-sound';
import { openWay } from '../browser/call-way';
import { openCamera, type Camera, type Facing } from '../browser/camera';
import { DECLINE_CALL, linesTo, START_CALL } from '../data/call';
import {
  changeCall,
  currentCall,
  endCall,
  enterCall,
  leaveCall,
  type CurrentCall,
} from './use-call';

/*
 * Going on a call: the engine (lib/call.ts) put together with the server's
 * line, the browser's ways, the camera and the page's audio. It carries the
 * codec, so it loads with the first call, not with the app.
 */

/** The other end's telephone rings this often in a caller's ear. */
const WAITING_MS = 4000;

/** What the call they're in holds, for what they can do in it. */
let held: Held | null = null;
type Held = ReturnType<typeof hold>;

/** Everything a call has open. Each is let go of by `end`, however it ends. */
function hold(client: ApolloClient, sound: CallSound) {
  let camera: Camera | null = null;
  let engine: OnCall | null = null;
  let waiting: ReturnType<typeof setInterval> | undefined;
  const sleep = keepAwake();
  // Awake again, or on another network: what was lost may be found at once.
  const wake = () => {
    if (!document.hidden) engine?.wake();
  };
  window.addEventListener('online', wake);
  document.addEventListener('visibilitychange', wake);

  /** Tells the others and the screen at once how they show themselves, so the two can't disagree. */
  function show(showing: Partial<Showing>, besides?: Partial<CurrentCall>) {
    if (held !== it) return;
    engine?.show(showing);
    changeCall({ ...showing, ...besides });
  }

  /** Whoever called hears it ring, for as long as it does. */
  function ring(rings: boolean) {
    if (rings && !waiting) {
      sound.waiting();
      waiting = setInterval(sound.waiting, WAITING_MS);
    } else if (!rings) {
      clearInterval(waiting);
      waiting = undefined;
    }
  }

  const it = {
    tick: (samples: Float32Array | null) => engine?.tick(samples),
    show,

    /** Opens the camera, or closes it whenever it isn't shown: its light says whether it looks. */
    film(on: boolean, facing: Facing) {
      camera?.close();
      camera = on
        ? openCamera(facing, () => {
            camera = null;
            show({ camera: false }, { unseen: true });
          })
        : null;
      show({ camera: on }, { facing, unseen: false });
    },

    /** Joins the call it turned out to be, showing themselves as they've chosen meanwhile. */
    join(callId: string, { muted, camera: filming }: Showing) {
      const joined = createCall(
        {
          openLine: linesTo(callId),
          giveUp: () => void declineCall(client, callId),
          openWay,
          play: sound.play,
          look: (light) => camera?.look(light) ?? false,
          now: () => performance.now(),
          after(ms, act) {
            const timer = setTimeout(act, ms);
            return () => clearTimeout(timer);
          },
        },
        { muted, camera: filming }
      );
      engine = joined;
      joined.subscribe(() => {
        const state = joined.state();
        ring(isRinging(state));
        if (state.over) it.end(state.over);
      });
      changeCall({ joined: { callId, engine: joined } });
    },

    hangUp() {
      if (engine) engine.leave();
      else it.end('left');
    },

    end(over: Ending | 'left') {
      if (held !== it) return;
      held = null;
      clearInterval(waiting);
      camera?.close();
      sleep();
      window.removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', wake);
      sound.hangUp();
      if (over !== 'left') audio.beep('over');
      endCall(over);
    },
  };
  return it;
}

/**
 * Goes on a call: `find` gives its id, or null if it couldn't be had. The
 * sound opens at once, by the click that asked for it, which phones want;
 * the rest follows.
 */
async function goOn(
  client: ApolloClient,
  chatId: string,
  camera: boolean,
  find: () => Promise<string | null>
) {
  leaveCall();
  let mine: Held | null = null;
  const sound = audio.call(openCallSound, {
    moment: (samples) => mine?.tick(samples),
    unheard: () => mine?.show({ muted: true }, { unheard: true }),
  });
  if (!sound) return;
  const now = (mine = held = hold(client, sound));
  enterCall({
    chatId,
    joined: null,
    over: null,
    muted: false,
    camera,
    facing: 'user',
    unheard: false,
    unseen: false,
    shown: true,
    hangUp: now.hangUp,
  });
  now.film(camera, 'user');

  const callId = await find().catch(() => null);
  const call = currentCall();
  if (held === now && call) {
    if (callId) now.join(callId, call);
    else now.end('failed');
  } else if (callId && (call?.chatId !== chatId || call.over)) {
    // Hung up meanwhile, with no line to say so by. Calling there again
    // since, they're in this same call, which goes on.
    void declineCall(client, callId);
  }
}

/** Calls everyone in a chat, or joins the call that's on there. */
export const startCall = (
  client: ApolloClient,
  chatId: string,
  camera: boolean
) =>
  goOn(client, chatId, camera, async () => {
    const { data } = await client.mutate({
      mutation: START_CALL,
      variables: { chatId },
    });
    return data?.startCall.call?.id ?? null;
  });

/** Answers a call, or joins one that's on. */
export const joinCall = (
  client: ApolloClient,
  chatId: string,
  callId: string,
  camera: boolean
) => goOn(client, chatId, camera, () => Promise.resolve(callId));

/** Says no to a call, for every device it rings on; or hangs up one we have no line to. */
export const declineCall = (client: ApolloClient, callId: string) =>
  client
    .mutate({ mutation: DECLINE_CALL, variables: { callId } })
    .catch(() => undefined);

/** Whether the others hear them. */
export const mute = (muted: boolean) => held?.show({ muted });

/** Whether the others see them, and by which camera. */
export const film = (camera: boolean, facing: Facing) =>
  held?.film(camera, facing);
