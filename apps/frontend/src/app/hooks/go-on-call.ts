import type { ApolloClient } from '@apollo/client';
import { createCall, type OnCall } from '../../lib/call';
import type { CallSound } from '../../lib/audio';
import { audio } from '../browser/audio';
import { keepAwake } from '../browser/awake';
import { openCallSound } from '../browser/call-sound';
import { openWay } from '../browser/call-way';
import { openCamera, type Camera } from '../browser/camera';
import { DECLINE_CALL, linesTo, START_CALL } from '../data/call';
import {
  changeCall,
  currentCall,
  endCall,
  enterCall,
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
function hold(sound: CallSound) {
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

  /** Opens the camera, or closes it whenever it isn't shown: its light says whether it looks. */
  function film(on: boolean, facing: CurrentCall['facing']) {
    camera?.close();
    camera = on
      ? openCamera(facing, () => {
          camera = null;
          engine?.film(false);
          changeCall({ camera: false, unseen: true });
        })
      : null;
    engine?.film(on);
  }

  /** The caller hears it ring, for as long as it does and nobody has answered. */
  function ring({
    over,
    connected,
    since,
    ringing,
  }: ReturnType<OnCall['state']>) {
    const rings = !over && connected && since === null && ringing.length > 0;
    if (rings && !waiting) {
      sound.waiting();
      waiting = setInterval(sound.waiting, WAITING_MS);
    } else if (!rings) {
      clearInterval(waiting);
      waiting = undefined;
    }
  }

  const it = {
    engine: () => engine,
    tick: (samples: Float32Array | null) => engine?.tick(samples),
    film,

    join(callId: string, { muted, camera: filming }: CurrentCall) {
      const joined = createCall(
        {
          openLine: linesTo(callId),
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
        ring(state);
        if (state.over) it.end(state.over);
      });
      return joined;
    },

    end(over: Parameters<typeof endCall>[0]) {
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
  currentCall()?.hangUp();
  let mine: Held | null = null;
  const sound = audio.call(openCallSound, {
    moment: (samples) => mine?.tick(samples),
    unheard: () => {
      changeCall({ unheard: true, muted: true });
      mine?.engine()?.mute(true);
    },
  });
  if (!sound) return;
  const now = (mine = held = hold(sound));
  const hangUp = () => {
    const engine = now.engine();
    const callId = currentCall()?.callId;
    // Without a line to close, the server would hold our place a while.
    if (callId && !engine?.state().connected) void declineCall(client, callId);
    if (engine) engine.leave();
    else now.end('left');
  };
  enterCall({
    chatId,
    callId: null,
    engine: null,
    over: null,
    muted: false,
    camera,
    facing: 'user',
    unheard: false,
    unseen: false,
    shown: true,
    hangUp,
  });
  now.film(camera, 'user');

  const callId = await find().catch(() => null);
  const call = currentCall();
  if (held !== now || !call) {
    // Hung up meanwhile, or on another call since: there's no line to say so by.
    if (callId) void declineCall(client, callId);
  } else if (!callId) now.end('failed');
  else changeCall({ callId, engine: now.join(callId, call) });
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
export function mute(muted: boolean) {
  held?.engine()?.mute(muted);
  changeCall({ muted });
}

/** Whether the others see them, and by which camera. */
export function film(camera: boolean, facing: CurrentCall['facing']) {
  held?.film(camera, facing);
  changeCall({ camera, facing, unseen: false });
}
