/** Gives a camera or a microphone back, which goes dark at once; that it's gone is no news to anyone. */
export function letGo(stream: MediaStream): void {
  for (const track of stream.getTracks()) {
    track.onended = null;
    track.stop();
  }
}
