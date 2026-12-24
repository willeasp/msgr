import {
  LIGHT_SIDE,
  NUMBERS,
  PACKET_MS,
  unpacked,
  writeLight,
  type Light,
} from '@msgr/media';
import { describe, expect, it } from 'vitest';
import { createPeer, type Moment } from './call-peer';

const SAID = Uint8Array.of(1, 2, 3);
const light = (level: number): Light =>
  new Uint8Array(LIGHT_SIDE * LIGHT_SIDE).fill(level);
const picture = (level: number, before: Light | null, from: number | null) => {
  const shot = writeLight(light(level), before, 40);
  return { ...shot, picture: { from, coded: shot.bytes } };
};
const moment = (number: number, more: Partial<Moment> = {}): Moment => ({
  number,
  voice: null,
  earlier: null,
  picture: null,
  ...more,
});

/** Two ends, and what each sends the other at a moment, if it isn't lost. */
function both() {
  const [ours, theirs] = [createPeer(), createPeer()];
  let now = 0;
  return {
    ours,
    theirs,
    now: () => now,
    /** Ours to them; and theirs, about nothing in particular, back. */
    pass(what: Moment, { lost = false, back = true } = {}) {
      now += PACKET_MS;
      const packet = ours.pack(what, now);
      const brought =
        packet && !lost ? theirs.receive(packet, now + 50) : undefined;
      const answer = theirs.pack(moment(what.number), now + 60);
      if (answer && back) ours.receive(answer, now + 110);
      return { packet, brought, answer };
    },
  };
}

describe('the other end of a call', () => {
  it('knows what came, and what was lost, from their packets alone', () => {
    const { ours, pass } = both();
    pass(moment(1, { voice: SAID }));
    pass(moment(2, { voice: SAID }), { lost: true });
    expect(ours.got(2)).toBeNull();
    for (let n = 3; n < 9; n++) pass(moment(n, { voice: SAID }));
    expect([1, 2, 3].map(ours.got)).toEqual([true, false, true]);
    expect(ours.lost()).toBeGreaterThan(0);
  });

  it('is told of a picture soon, and of being told never', () => {
    const { ours, pass } = both();
    pass(moment(1));
    pass(moment(2, { picture: picture(90, null, null).picture }));
    expect(ours.got(2)).toBeNull();
    pass(moment(3));
    expect(ours.got(2)).toBe(true);
    const chatter = [4, 5, 6, 7, 8].map((n) => pass(moment(n)));
    expect(chatter.every(({ packet, answer }) => !packet && !answer)).toBe(
      true
    );
  });

  it('says that it is there about once a second, when there is nothing else', () => {
    const { ours } = both();
    const said = Array.from({ length: 80 }, (_, n) => ours.pack(moment(n), n));
    expect(said.filter(Boolean)).toHaveLength(10);
  });

  it('takes each packet once, whichever way it came first', () => {
    const { ours, theirs } = both();
    const packet = ours.pack(moment(1, { voice: SAID }), 0) as Uint8Array;
    expect(theirs.receive(packet, 1)?.voice).toHaveLength(1);
    expect(theirs.receive(packet, 2)).toBeNull();
    expect(theirs.receive(Uint8Array.of(255, 255), 3)).toBeNull();
  });

  it('says what was said last again once packets get lost, heard once', () => {
    const { pass } = both();
    const said = (n: number, lost: boolean) =>
      pass(
        moment(n, { voice: Uint8Array.of(n), earlier: Uint8Array.of(n - 1) }),
        {
          lost,
        }
      ).brought?.voice.map((it) => it.number);
    expect(said(2, false)).toEqual([2]);
    for (let n = 3; n < 20; n++) said(n, n % 5 === 0);
    expect(said(20, true)).toBeUndefined();
    expect(said(21, false)).toEqual([20, 21]);
    expect(said(22, false)).toEqual([22]);
  });

  it('makes nothing of a picture that goes on from one that never came, and says so', () => {
    const { ours, pass } = both();
    const first = picture(90, null, null);
    const second = picture(150, first.light, 1);
    const third = picture(200, second.light, 2);
    expect(pass(moment(1, second), { lost: true }).brought).toBeUndefined();
    expect(
      pass(moment(2, { picture: second.picture })).brought?.light
    ).toBeNull();
    expect(
      pass(moment(3, { picture: third.picture, voice: SAID })).brought
    ).toMatchObject({ light: null, voice: [{ number: 3 }] });
    for (let n = 4; n < 10; n++) pass(moment(n, { voice: SAID }));
    expect([2, 3, 4].map(ours.got)).toEqual([false, false, true]);
  });

  it('shows the newest picture, never one that comes after a newer', () => {
    const { ours, theirs } = both();
    const [a, b] = [picture(60, null, null), picture(180, null, null)];
    const older = ours.pack(moment(1, { picture: a.picture }), 0) as Uint8Array;
    const newer = ours.pack(moment(2, { picture: b.picture }), 1) as Uint8Array;
    expect(theirs.receive(newer, 2)?.light).toEqual(b.light);
    expect(theirs.receive(older, 3)?.light).toBeNull();
    // But the next may go on from it.
    const next = picture(70, a.light, 1);
    const packet = ours.pack(moment(3, next), 4) as Uint8Array;
    expect(theirs.receive(packet, 5)?.light).toEqual(next.light);
  });

  it('goes on as numbers go round, and after a long silence', () => {
    const { ours, theirs, pass, now } = both();
    for (let n = 0; n < NUMBERS * 2.5; n++) {
      const { brought } = pass(moment(n % NUMBERS, { voice: SAID }));
      expect(brought?.voice).toHaveLength(1);
    }
    expect(ours.lost()).toBe(0);
    // Gone for most of a round: their numbers have all been used before.
    const packet = ours.pack(moment(100, { voice: SAID }), now()) as Uint8Array;
    expect(theirs.receive(packet, now() + 20_000)?.voice).toHaveLength(1);
  });

  it('sees how late packets are by the soonest there has been', () => {
    const [ours, theirs] = [createPeer(), createPeer()];
    let now = 0;
    const send = (n: number, ms: number) => {
      now += PACKET_MS;
      const packet = ours.pack(moment(n, { voice: SAID }), now) as Uint8Array;
      theirs.receive(packet, now + ms);
      const back = theirs.pack(moment(n, { voice: SAID }), now + ms);
      ours.receive(back as Uint8Array, now + ms * 2);
    };
    for (let n = 1; n < 10; n++) send(n, 40);
    expect(ours.late()).toBeLessThan(10);
    for (let n = 10; n < 30; n++) send(n, 400);
    expect(ours.late()).toBeGreaterThan(600);
  });

  it('leaves out what was said before rather than send more than fits', () => {
    const { ours, pass } = both();
    for (let n = 1; n < 20; n++)
      pass(moment(n, { voice: SAID }), { lost: n % 4 === 0 });
    const packet = ours.pack(
      moment(20, {
        voice: new Uint8Array(60),
        earlier: new Uint8Array(60),
        picture: { from: null, coded: new Uint8Array(1120) },
      }),
      9999
    ) as Uint8Array;
    expect(unpacked(packet)).toMatchObject({ earlier: null });
  });
});
