import { useState } from 'react';
import { keep, kept } from '../browser/storage';

/** Whether to go on a call with the camera on, as it was the last time; on, the first. */
export function useCallCamera() {
  const [camera, setCamera] = useState(() => kept('callCamera') !== 'off');
  return {
    camera,
    setCamera(on: boolean) {
      keep('callCamera', on ? 'on' : 'off');
      setCamera(on);
    },
  };
}
