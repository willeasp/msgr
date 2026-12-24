import { useSyncExternalStore } from 'react';
import type { Showing } from '@msgr/media';
import type { CallState, OnCall } from '../../lib/call';
import type { Ending } from '../../lib/call-words';
import type { Facing } from '../browser/camera';

/*
 * The one call the viewer can be in, from this page: started or answered
 * here, whatever view is on screen, and over when they hang up, the server
 * says so, or their session ends. The page's only one, so it's kept beside
 * React rather than in it, as the page's audio is. This is only what the
 * page always needs of it; going on a call is go-on-call.ts's, which loads
 * with the first one.
 */

/** A call the viewer is in, joining, or has just been in; and how they show themselves in it. */
export interface CurrentCall extends Showing {
  readonly chatId: string;
  /** Null until the server has said which call it is. */
  readonly joined: { readonly callId: string; readonly engine: OnCall } | null;
  /** Null while it's on. */
  readonly over: Ending | null;
  readonly facing: Facing;
  /** There's no microphone, so nobody hears them. */
  readonly unheard: boolean;
  /** The camera couldn't be had when they last asked for it. */
  readonly unseen: boolean;
  /** Whether its window is on screen; put away, on a phone, it goes on. */
  readonly shown: boolean;
  /** Leaves it, letting go of all it holds. */
  readonly hangUp: () => void;
}

let current: CurrentCall | null = null;
const listeners = new Set<() => void>();

/** The call they're in now, for whoever isn't rendering. */
export const currentCall = () => current;

function become(next: CurrentCall | null) {
  current = next;
  for (const listener of listeners) listener();
}

/** They're in this call now, having left any other (`leaveCall`). */
export const enterCall = (call: CurrentCall) => become(call);

/** Something about the call they're in has changed. */
export const changeCall = (changed: Partial<CurrentCall>) => {
  if (current) become({ ...current, ...changed });
};

/** It's over. Its window stays to say why, unless they left it themselves. */
export function endCall(over: Ending | 'left') {
  if (!current) return;
  if (over === 'left') become(null);
  else changeCall({ over, shown: true });
}

/** Hangs up, if there's a call; and puts away the window of one that's over. */
export function leaveCall() {
  if (!current) return;
  if (current.over) become(null);
  else current.hangUp();
}

/** Puts the call's window away, or brings it back; the call goes on. */
export const showCall = (shown: boolean) => changeCall({ shown });

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The call the viewer is in, joining, or has just been in; null for none. */
export const useCall = (): CurrentCall | null =>
  useSyncExternalStore(subscribe, currentCall);

const nothing = () => () => undefined;
const none = () => null;

/** How a call goes: who's in it, and whether we are; null until it's joined. */
export const useCallState = (engine: OnCall | null): CallState | null =>
  useSyncExternalStore(
    engine ? engine.subscribe : nothing,
    engine ? engine.state : none
  );
