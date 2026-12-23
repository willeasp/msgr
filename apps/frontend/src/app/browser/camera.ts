import { LIGHT_SIDE, type Light } from '@msgr/media';

/*
 * The camera, for a call: open only while it's shown to others, and looked
 * through once a moment. What it sees is made small and grey at once; no
 * picture of it is ever kept, or leaves this file any other way.
 */

/** Towards whoever holds the phone, or away from them. */
export type Facing = 'user' | 'environment';

export interface Camera {
  /** Puts what it sees now, square and grey, in `light`; false until it sees anything. */
  look(light: Light): boolean;
  close(): void;
}

/** Opens it; `failed` with why, once, if it can't or is taken away. */
export function openCamera(
  facing: Facing,
  failed: (error: unknown) => void
): Camera {
  let closed = false;
  let stream: MediaStream | null = null;
  const video = document.createElement('video');
  Object.assign(video, { muted: true, playsInline: true, autoplay: true });
  const canvas = document.createElement('canvas');
  canvas.width = LIGHT_SIDE;
  canvas.height = LIGHT_SIDE;
  const context = canvas.getContext('2d', {
    alpha: false,
    willReadFrequently: true,
  });

  const close = () => {
    closed = true;
    video.srcObject = null;
    for (const track of stream?.getTracks() ?? []) {
      track.onended = null;
      track.stop();
    }
    stream = null;
  };
  const fail = (error: unknown) => {
    if (closed) return;
    close();
    failed(error);
  };

  ask(facing)
    .then((opened) => {
      stream = opened;
      if (closed) return close();
      for (const track of opened.getTracks()) {
        track.onended = () => fail(new Error('The camera is gone'));
      }
      video.srcObject = opened;
      return video.play();
    })
    .catch(fail);

  return {
    look(light) {
      const { videoWidth, videoHeight } = video;
      const side = Math.min(videoWidth, videoHeight);
      if (!context || side === 0 || video.readyState < 2) return false;
      context.drawImage(
        video,
        (videoWidth - side) / 2,
        (videoHeight - side) / 2,
        side,
        side,
        0,
        0,
        LIGHT_SIDE,
        LIGHT_SIDE
      );
      const { data } = context.getImageData(0, 0, LIGHT_SIDE, LIGHT_SIDE);
      for (let i = 0, at = 0; i < light.length; i++, at += 4) {
        light[i] =
          (77 * data[at] + 150 * data[at + 1] + 29 * data[at + 2]) >> 8;
      }
      return true;
    },
    close,
  };
}

/** As little as the camera will give: more would only be thrown away, and warm the phone. */
const ask = async (facing: Facing) =>
  navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: facing,
      width: { ideal: 320 },
      height: { ideal: 240 },
      frameRate: { ideal: 15 },
    },
  });
