import { PACKET_MS } from '@msgr/media';
import type { OpenCall } from '../../lib/audio';
import type { Heard, Said } from './call-sound.worklet';
import soundUrl from './call-sound.worklet?worker&url';

/*
 * A call's speaker and microphone, for the page's audio alone, which holds
 * them while it's calling (lib/audio.ts): both on one worklet, whose moments
 * keep the call's time.
 */

/** Without a moment for so long the audio thread stands still, and a timer keeps the time. */
const STILL_MS = PACKET_MS * 2.5;

export const openCallSound: OpenCall = ({ moment, unheard }) => {
  // Its own context, let go with the call: iOS gives one opened beside a
  // microphone another rate and another speaker than one that only plays.
  const audio = new AudioContext({ latencyHint: 'interactive' });
  void audio.resume().catch(() => undefined);
  let worklet: AudioWorkletNode | null = null;
  let stream: MediaStream | null = null;
  let closed = false;
  let last = performance.now();

  const connect = () => {
    if (worklet && stream) {
      audio.createMediaStreamSource(stream).connect(worklet);
    }
  };
  audio.audioWorklet
    .addModule(soundUrl)
    .then(() => {
      if (closed) return;
      worklet = new AudioWorkletNode(audio, `call-sound-${PACKET_MS}`, {
        outputChannelCount: [1],
        channelCount: 1,
        channelCountMode: 'explicit',
      });
      worklet.port.onmessage = ({ data }: MessageEvent<Heard>) => {
        last = performance.now();
        moment(data);
      };
      worklet.connect(audio.destination);
      connect();
    })
    .catch(() => undefined); // Unheard and unhearing, a call can still be seen.

  // Asked for once: the browser's own echo and noise cancelling, without
  // which everyone would hear themselves.
  askForMicrophone()
    .then((opened) => {
      if (closed) return letGo(opened);
      stream = opened;
      // Unplugged, or taken back.
      for (const track of opened.getTracks()) {
        track.onended = () => unheard(new Error('The microphone is gone'));
      }
      connect();
    })
    .catch(unheard);

  // iOS stops the audio thread for a phone call, and any browser may until
  // the page has been clicked; pictures go on all the same.
  const timer = setInterval(() => {
    if (performance.now() - last > STILL_MS) moment(null);
  }, PACKET_MS);
  const wake = () => {
    if (!document.hidden) void audio.resume().catch(() => undefined);
  };
  document.addEventListener('visibilitychange', wake);
  document.addEventListener('pointerdown', wake);

  return {
    play(seat, number, samples) {
      const said: Said = { seat, number, samples };
      worklet?.port.postMessage(said, [samples.buffer]);
    },
    // Two soft hums, as a telephone rings at the other end.
    waiting() {
      const start = audio.currentTime;
      const volume = audio.createGain();
      volume.gain.setValueAtTime(0, start);
      volume.gain.linearRampToValueAtTime(0.05, start + 0.02);
      volume.gain.setValueAtTime(0.05, start + 0.9);
      volume.gain.linearRampToValueAtTime(0, start + 1);
      volume.connect(audio.destination);
      for (const pitch of [400, 450]) {
        const tone = audio.createOscillator();
        tone.frequency.value = pitch;
        tone.connect(volume);
        tone.start(start);
        tone.stop(start + 1);
      }
    },
    close() {
      closed = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', wake);
      document.removeEventListener('pointerdown', wake);
      if (stream) letGo(stream);
      void audio.close().catch(() => undefined);
    },
  };
};

/** Rejects, too, where a browser has no microphones to ask for. */
const askForMicrophone = async () =>
  navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

function letGo(stream: MediaStream) {
  for (const track of stream.getTracks()) {
    track.onended = null;
    track.stop();
  }
}
