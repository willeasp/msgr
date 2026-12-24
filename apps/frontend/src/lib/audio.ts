import { SOUND_RATE, synthesizeSound, type SoundCodes } from '@msgr/media';

/*
 * The page's audio, all in one place: the speaker, the microphone, the
 * beeps, and what an iPhone is told about them. It is always exactly one of
 * five things, and only play, stop, record, call and away change it:
 *
 *   idle ─play→ playing ─(it ends, stop, away)→ idle
 *   idle, playing ─record→ asking ─(granted)→ recording ─(finish, cancel, fails)→ idle
 *                            └─(refused, cancel)→ idle
 *   any but calling ─call→ calling ─(hang up)→ idle
 *
 * So a sound never plays while the microphone is asked for, recording or in
 * a call, a call has the sound to itself from its first moment to its last,
 * and what iOS is told follows from the state alone (`sessionFor`), never
 * from whoever touched it last. Whatever a state holds (the sound playing,
 * the open microphone) is let go by the transition out of it, on every
 * path. The browser's side is behind `AudioDevices`; `app/browser/audio.ts` is the
 * real one, and the tests use their own.
 */

/** What iOS is told the page does with sound (`navigator.audioSession`). */
export type Session = 'auto' | 'playback' | 'play-and-record';

/** What the browser does for the page's audio. */
export interface AudioDevices {
  /** Tells the device what the page is about to do with sound. */
  session(type: Session): void;
  /**
   * Starts `samples`, at `rate` a second, from `from` seconds; `ended` once
   * they've played out. Throws if it can't play.
   */
  play(
    samples: Float32Array<ArrayBuffer>,
    rate: number,
    from: number,
    ended: () => void
  ): Output;
  /** A short tone, over whatever is playing. */
  beep(tone: Tone): void;
  /** Lets the speaker go: the next play starts afresh. */
  release(): void;
  /**
   * Opens the microphone and starts recording; rejects with why it couldn't.
   * `failed` once recording breaks off by itself.
   */
  openMicrophone(failed: (error: unknown) => void): Promise<Input>;
}

/** What the page says without words: a message came, someone's calling, a call is over. */
export type Tone = 'alert' | 'ring' | 'over';

/** What a call hears of its sound. */
export interface CallEvents {
  /**
   * Eight times a second, for as long as it's open, whatever happens to the
   * microphone: what was heard (`PACKET_MS` of it), or null for nothing.
   */
  moment(samples: Float32Array<ArrayBuffer> | null): void;
  /** There's no microphone to be had, and why; once at most. */
  unheard(error: unknown): void;
}

/** Opens a call's sound on the device, both ways. Never throws: a call goes on without. */
export type OpenCall = (events: CallEvents) => CallOutput;

/** A call's sound, to everyone's ears here. */
export interface CallOutput {
  /** Plays someone's moment once it's due (lib/call-playout.ts). */
  play(seat: number, number: number, samples: Float32Array<ArrayBuffer>): void;
  /** Rings softly at the other end, for whoever is waiting. */
  waiting(): void;
  /** Lets go of the speaker and the microphone. */
  close(): void;
}

/** A call's sound while it has it: once over, nothing it's asked does anything. */
export interface CallSound {
  play: CallOutput['play'];
  waiting: CallOutput['waiting'];
  hangUp(): void;
}

/** A sound the device is playing. */
export interface Output {
  /** Seconds since it started. */
  elapsed(): number;
  stop(): void;
}

/** The open microphone, recording. Either way out lets it go. */
export interface Input {
  /** Stops, and gives what was recorded. */
  finish(): Promise<Blob>;
  /** Stops, keeping nothing. */
  discard(): void;
}

/** What the page's audio is doing, as the screen shows it. */
export type AudioState =
  | { readonly kind: 'idle' }
  | {
      readonly kind: 'playing';
      /** The player that started it: a message's, or a dialog's. */
      readonly owner: string;
      /** Where in the sound it started, and how long the sound is, in seconds. */
      readonly from: number;
      readonly duration: number;
    }
  | { readonly kind: 'asking' }
  | { readonly kind: 'recording' }
  | { readonly kind: 'calling' };

/** What a recording that a call broke off fails with, and one asked for during a call. */
export class InACall extends Error {
  override name = 'InACall';
}

/**
 * What iOS must be told for each state: music while playing, so the silent
 * switch doesn't mute it; recording while asking for and using the
 * microphone, a call included, which iOS refuses to a page that says it only
 * plays.
 */
export const sessionFor = (state: AudioState): Session =>
  state.kind === 'playing'
    ? 'playback'
    : state.kind === 'idle'
    ? 'auto'
    : 'play-and-record';

/** A recording under way, from the moment it's asked for. */
export interface Recording {
  /**
   * True once the microphone is open and recording; false if it was
   * cancelled first. Rejects with why the microphone was refused.
   */
  readonly started: Promise<boolean>;
  /**
   * Stops and gives what was recorded: null if it never started, was
   * cancelled or broke off. The microphone goes back. The same promise
   * every time.
   */
  finish(): Promise<Blob | null>;
  /** Stops and keeps nothing; the microphone goes back. Once it's over, nothing. */
  cancel(): void;
}

export type Audio = ReturnType<typeof createAudio>;

// What each state holds, beside what it shows. A token tells this playing
// or recording from any before or after it, so a late callback from one
// that's over changes nothing.
type Now =
  | { readonly kind: 'idle' }
  | {
      readonly kind: 'playing';
      readonly shown: AudioState & { kind: 'playing' };
      readonly token: object;
      readonly output: Output;
    }
  | {
      readonly kind: 'asking';
      readonly token: object;
      readonly failed: (error: unknown) => void;
    }
  | {
      readonly kind: 'recording';
      readonly token: object;
      readonly input: Input;
      readonly failed: (error: unknown) => void;
    }
  | {
      readonly kind: 'calling';
      readonly token: object;
      readonly output: CallOutput;
    };

const IDLE: AudioState = { kind: 'idle' };
const ASKING: AudioState = { kind: 'asking' };
const RECORDING: AudioState = { kind: 'recording' };
const CALLING: AudioState = { kind: 'calling' };

export function createAudio(
  devices: AudioDevices,
  synthesize: (codes: SoundCodes) => Float32Array<ArrayBuffer> = synthesizeSound
) {
  let now: Now = { kind: 'idle' };
  let shown: AudioState = IDLE;
  let told: Session = 'auto';
  const listeners = new Set<() => void>();
  // Each sound is made into samples on its first play, and kept with it.
  const made = new WeakMap<SoundCodes, Float32Array<ArrayBuffer>>();

  /** Tells the device what a state needs, before entering it, and only when it changes. */
  const tell = (state: AudioState) => {
    const session = sessionFor(state);
    if (session === told) return;
    told = session;
    devices.session(session);
  };

  const become = (next: Now) => {
    now = next;
    shown =
      next.kind === 'playing'
        ? next.shown
        : next.kind === 'asking'
        ? ASKING
        : next.kind === 'recording'
        ? RECORDING
        : next.kind === 'calling'
        ? CALLING
        : IDLE;
    tell(shown);
    for (const listener of listeners) listener();
  };

  const holds = (token: object) => now.kind !== 'idle' && now.token === token;

  /** Stops the sound playing, if one is, leaving the state to the caller. */
  const silence = () => {
    if (now.kind === 'playing') now.output.stop();
  };

  const stopPlaying = () => {
    if (now.kind !== 'playing') return;
    silence();
    become({ kind: 'idle' });
  };

  /** Whether a sound or a beep may be heard: not where it would be recorded, or cut across a call. */
  const free = () => now.kind === 'idle' || now.kind === 'playing';

  const samplesOf = (codes: SoundCodes) => {
    let samples = made.get(codes);
    if (!samples) {
      samples = synthesize(codes);
      made.set(codes, samples);
    }
    return samples;
  };

  return {
    state: () => shown,

    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /** Seconds into the sound playing, or 0. */
    position() {
      if (now.kind !== 'playing') return 0;
      const { from, duration } = now.shown;
      return Math.min(duration, from + Math.max(0, now.output.elapsed()));
    },

    /**
     * Plays the sound for `owner` from `from` seconds, stopping any other.
     * Nothing plays while the microphone is in use, or in a call. Call it
     * from a click: phones only start sound for one.
     */
    play(owner: string, codes: SoundCodes, from = 0) {
      if (!free()) return;
      // Straight from one sound to the next, without idling between.
      silence();
      const samples = samplesOf(codes);
      const duration = samples.length / SOUND_RATE;
      const next = {
        kind: 'playing',
        owner,
        from: Math.min(Math.max(0, from), duration),
        duration,
      } as const;
      const token = {};
      tell(next);
      let output: Output;
      try {
        output = devices.play(samples, SOUND_RATE, next.from, () => {
          if (holds(token)) become({ kind: 'idle' });
        });
      } catch {
        // The device couldn't play it; the next press tries again.
        become({ kind: 'idle' });
        return;
      }
      become({ kind: 'playing', shown: next, token, output });
    },

    /** Stops the sound playing, or only `owner`'s if it's given. */
    stop(owner?: string) {
      if (now.kind !== 'playing') return;
      if (owner === undefined || now.shown.owner === owner) stopPlaying();
    },

    /**
     * Asks for the microphone and records, stopping any sound playing; one
     * recording at a time, and none in a call. `failed` if it breaks off, by
     * itself or for a call.
     */
    record(failed: (error: unknown) => void): Recording {
      if (!free()) {
        const busy = Promise.reject(
          now.kind === 'calling'
            ? new InACall('In a call')
            : new Error('Already recording')
        );
        return {
          started: busy,
          finish: () => Promise.resolve(null),
          cancel: () => undefined,
        };
      }
      silence();
      const token = {};
      become({ kind: 'asking', token, failed });
      const started = devices
        .openMicrophone((error) => {
          if (now.kind !== 'recording' || now.token !== token) return;
          const { input } = now;
          become({ kind: 'idle' });
          input.discard();
          failed(error);
        })
        .then(
          (input) => {
            // Cancelled while asking: the microphone goes straight back.
            if (!holds(token)) {
              input.discard();
              return false;
            }
            become({ kind: 'recording', token, input, failed });
            return true;
          },
          (error: unknown) => {
            if (holds(token)) become({ kind: 'idle' });
            throw error;
          }
        );
      let finished: Promise<Blob | null> | null = null;
      return {
        started,
        finish() {
          if (finished) return finished;
          if (now.kind === 'recording' && now.token === token) {
            const { input } = now;
            become({ kind: 'idle' });
            finished = input.finish();
          } else {
            if (holds(token)) become({ kind: 'idle' });
            finished = Promise.resolve(null);
          }
          return finished;
        },
        cancel() {
          if (!holds(token)) return;
          const was = now;
          become({ kind: 'idle' });
          if (was.kind === 'recording') was.input.discard();
        },
      };
    },

    /**
     * Gives the sound to a call, from this moment until it hangs up: a sound
     * playing stops, and a recording breaks off, keeping nothing. Null if a
     * call has it already. Call it from a click, as `play`. `open` is the
     * device's side (app/browser/call-sound.ts), which loads with the first
     * call rather than with the app.
     */
    call(open: OpenCall, events: CallEvents): CallSound | null {
      if (now.kind === 'calling') return null;
      const was = now;
      silence();
      const token = {};
      // The microphone goes back before the call asks for it.
      if (was.kind === 'recording') was.input.discard();
      tell(CALLING);
      const output = open({
        moment: (samples) => {
          if (holds(token)) events.moment(samples);
        },
        unheard: (error) => {
          if (holds(token)) events.unheard(error);
        },
      });
      become({ kind: 'calling', token, output });
      if (was.kind === 'asking' || was.kind === 'recording') {
        was.failed(new InACall('A call began'));
      }
      return {
        play(seat, number, samples) {
          if (holds(token)) output.play(seat, number, samples);
        },
        waiting() {
          if (holds(token)) output.waiting();
        },
        hangUp() {
          if (!holds(token)) return;
          output.close();
          become({ kind: 'idle' });
        },
      };
    },

    /**
     * A beep, over any sound playing; never while the microphone is asked
     * for, recording or in a call, where others would hear it. It changes
     * nothing, so it keeps to the silent switch, as an alert should.
     */
    beep(tone: Tone = 'alert') {
      if (free()) devices.beep(tone);
    },

    /**
     * The page has gone out of sight: the sound stops and the speaker is let
     * go, since iOS leaves it stuck once the app has been away. A recording
     * carries on, and so does a call.
     */
    away() {
      stopPlaying();
      if (now.kind !== 'calling') devices.release();
    },
  };
}
