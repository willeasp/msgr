import type { CallPorts } from '../../lib/call';

/*
 * The way straight to another page in a call: WebRTC's data channel, over
 * UDP, encrypted between the two browsers alone. It carries packets as they
 * are, never again when one is lost and never in line for one that is, which
 * is all a call wants of it; the rest of WebRTC, its own pictures and voices,
 * takes a hundred times as much and stays unused (ADR 0020).
 */

/** Broken for this long, a way is looked for afresh; it often comes back by itself. */
const BROKEN_MS = 3000;
/** With this much waiting to go, more would only come late: it goes the other way round. */
const WAITING = 4096;

/** What the two say to each other to meet. */
interface Said {
  readonly description?: RTCSessionDescriptionInit;
  /** Which offer it is, or answers: words get lost, and an old answer fits no new offer. */
  readonly round?: number;
  readonly candidate?: RTCIceCandidateInit;
  /** The one who answers asks the one who offers to start again. */
  readonly again?: true;
}

export const openWay: CallPorts['openWay'] = (
  offers,
  stun,
  { say, packet }
) => {
  // Not every browser has it: iOS in Lockdown Mode doesn't.
  if (typeof RTCPeerConnection === 'undefined') return NO_WAY;
  const tell = (said: Said) => say(JSON.stringify(said));
  const peer = new RTCPeerConnection({
    iceServers: stun ? [{ urls: stun }] : [],
  });
  const channel = peer.createDataChannel('call', {
    negotiated: true,
    id: 0,
    ordered: false,
    maxRetransmits: 0,
  });
  channel.binaryType = 'arraybuffer';
  channel.onmessage = ({ data }: MessageEvent<unknown>) => {
    if (data instanceof ArrayBuffer) packet(new Uint8Array(data));
  };

  let broken: ReturnType<typeof setTimeout> | undefined;
  /** Candidates that came before the description they're for. */
  let early: RTCIceCandidateInit[] = [];
  // One thing at a time, in the order it was said: each changes what the
  // next may do. One that fails (a page of another make, a way since closed)
  // only leaves the way unfound, and the server carries the call.
  let working = Promise.resolve();
  const then = (work: () => Promise<void>) => {
    working = working.then(work).catch(() => undefined);
  };

  /** The newest offer, ours or theirs. One that was never answered is simply made again. */
  let round = 0;
  const offer = (iceRestart: boolean) =>
    then(async () => {
      await peer.setLocalDescription(await peer.createOffer({ iceRestart }));
      const description = peer.localDescription;
      if (description) tell({ description, round: ++round });
    });
  const again = () => {
    clearTimeout(broken);
    broken = undefined;
    if (offers) offer(true);
    else tell({ again: true });
  };

  peer.onicecandidate = ({ candidate }) => {
    if (candidate) tell({ candidate: candidate.toJSON() });
  };
  peer.oniceconnectionstatechange = () => {
    const { iceConnectionState: state } = peer;
    if (state === 'connected' || state === 'completed') {
      clearTimeout(broken);
      broken = undefined;
    } else if (state === 'failed' || state === 'disconnected') {
      broken ??= setTimeout(again, BROKEN_MS);
    }
  };
  if (offers) offer(false);

  return {
    hear: (said) =>
      then(async () => {
        const words = JSON.parse(said) as Said;
        const { description, candidate, again: asked, ...of } = words;
        if (asked && offers) return offer(true);
        if (description) {
          if (offers && of.round !== round) return;
          await peer.setRemoteDescription(description);
          for (const one of early) await peer.addIceCandidate(one);
          early = [];
          if (description.type !== 'offer') return;
          await peer.setLocalDescription();
          const answer = peer.localDescription;
          if (answer) tell({ description: answer, round: of.round });
        } else if (candidate) {
          if (peer.remoteDescription) await peer.addIceCandidate(candidate);
          else early.push(candidate);
        }
      }),
    send(bytes) {
      if (channel.readyState !== 'open') return false;
      if (channel.bufferedAmount > WAITING) return false;
      channel.send(bytes);
      return true;
    },
    again() {
      const { iceConnectionState: state } = peer;
      const found = state === 'connected' || state === 'completed';
      if (!found && state !== 'checking') again();
    },
    close() {
      clearTimeout(broken);
      peer.oniceconnectionstatechange = null;
      peer.onicecandidate = null;
      channel.onmessage = null;
      peer.close();
    },
  };
};

const NO_WAY = {
  hear: () => undefined,
  send: () => false,
  again: () => undefined,
  close: () => undefined,
};
