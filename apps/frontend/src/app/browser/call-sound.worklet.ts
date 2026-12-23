import { FRAME_LENGTH, PACKET_MS, SOUND_RATE, VOICE_FRAMES } from '@msgr/media';
import { createPlayout, type Playout } from '../../lib/call-playout';
import { createResampler } from '../../lib/resample';

/*
 * A call's sound on the browser's audio thread (ADR 0020), where nothing the
 * page does can make it stutter: everyone's voice played when it's due, and
 * the microphone's cut into moments. Its clock is the device's own, which
 * makes it the call's: every moment it posts is one the call sends.
 */

// What an AudioWorklet's module has around it; TypeScript's own types don't say.
declare const sampleRate: number;
declare function registerProcessor(
  name: string,
  processor: new () => AudioWorkletProcessor
): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

/** What the page posts: someone's packet, made samples. */
export interface Said {
  readonly seat: number;
  readonly number: number;
  readonly samples: Float32Array<ArrayBuffer>;
}

/** What it posts back: a moment of the microphone, or null while there's none. */
export type Heard = Float32Array<ArrayBuffer> | null;

const MOMENT = VOICE_FRAMES * FRAME_LENGTH;
/** How many samples are mixed at a time: under what one block of the device's takes. */
const MIXED = 16;
/** Someone unheard for so many samples has left, or will start afresh. */
const FORGOTTEN = SOUND_RATE * 30;

class CallSound extends AudioWorkletProcessor {
  private readonly voices = new Map<
    number,
    { readonly playout: Playout; last: number }
  >();
  private readonly toDevice = createResampler(SOUND_RATE, sampleRate);
  private readonly fromDevice = createResampler(sampleRate, SOUND_RATE);
  private readonly mixed = new Float32Array(MIXED);
  private readonly silence = new Float32Array(128);
  private moment = new Float32Array(MOMENT);
  private filled = 0;
  private listening = false;
  private played = 0;

  constructor() {
    super();
    this.port.onmessage = ({ data }: MessageEvent<Said>) => {
      let voice = this.voices.get(data.seat);
      if (!voice) {
        voice = { playout: createPlayout(), last: 0 };
        this.voices.set(data.seat, voice);
      }
      voice.last = this.played;
      voice.playout.add(data.number, data.samples);
    };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    const microphone = inputs[0]?.[0];
    const speaker = outputs[0]?.[0];
    if (speaker) this.speak(speaker);
    this.listen(microphone, speaker?.length ?? 128);
    return true;
  }

  private speak(speaker: Float32Array) {
    let at = this.toDevice.take(speaker);
    while (at < speaker.length) {
      const { mixed } = this;
      mixed.fill(0);
      for (const [seat, { playout, last }] of this.voices) {
        playout.mix(mixed);
        if (this.played - last > FORGOTTEN) this.voices.delete(seat);
      }
      this.played += MIXED;
      this.toDevice.put(mixed);
      at = this.toDevice.take(speaker, at);
    }
  }

  private listen(microphone: Float32Array | undefined, length: number) {
    if (microphone) this.listening = true;
    if (this.silence.length < length) return; // No device gives more at once.
    this.fromDevice.put(microphone ?? this.silence.subarray(0, length));
    for (;;) {
      this.filled = this.fromDevice.take(this.moment, this.filled);
      if (this.filled < MOMENT) return;
      const heard: Heard = this.listening ? this.moment : null;
      if (heard) this.port.postMessage(heard, [heard.buffer]);
      else this.port.postMessage(null);
      if (heard) this.moment = new Float32Array(MOMENT);
      this.filled = 0;
      this.listening = false;
    }
  }
}

registerProcessor(`call-sound-${PACKET_MS}`, CallSound);
