import {
  LIGHT_SIDE,
  PACKET_MS,
  SOUND_RATE,
  VOICE_SAMPLES,
  type CallEnd,
  type CallSaid,
  type CallSignal,
  type Light,
  type Seated,
} from '@msgr/media';
import { describe, expect, it } from 'vitest';
import { createCall, type LineEvents, type OnCall, type Whose } from './call';

/** What two ways say to each other to meet: whose they are. */
interface Words {
  readonly hello?: number;
  readonly back?: number;
}

/** How a network treats packets: how long they take, how much that varies, and the share lost. */
interface Network {
  readonly ms: number;
  readonly wobble?: number;
  readonly lost?: number;
}

function random(seed: number) {
  return () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 2 ** 32;
  };
}

/** A head before a wall, swaying `sway` pixels, seen by a camera with a little noise. */
function face(light: Light, t: number, sway: number, noise: () => number) {
  const x = 64 + sway * Math.sin(t * 2.1);
  const y = 56 + sway * 0.4 * Math.sin(t * 3.3);
  const mouth = 3 + 2.5 * Math.sin(t * 9);
  for (let i = 0; i < light.length; i++) {
    const px = i % LIGHT_SIDE;
    const py = Math.floor(i / LIGHT_SIDE);
    const head = ((px - x) / 25) ** 2 + ((py - y) / 33) ** 2 < 1;
    const eye = Math.abs(py - y + 7) < 3 && Math.abs(Math.abs(px - x) - 10) < 4;
    const lips = Math.abs(py - y - 14) < mouth && Math.abs(px - x) < 9;
    const body = py > y + 36 && Math.abs(px - x) < 52;
    const v = eye || lips ? 35 : head ? 185 : body ? 60 : 100 + px * 0.4;
    light[i] = v + (noise() - 0.5) * 5;
  }
}

/** A talker: words with short pauses, or nothing at all. */
function voice(t: number, talks: boolean): Float32Array {
  return Float32Array.from({ length: VOICE_SAMPLES }, (_, i) => {
    const at = t + i / SOUND_RATE;
    if (!talks || at % 2.4 > 1.6) return 0;
    let sum = 0;
    for (let h = 1; h < 12; h++)
      sum += Math.sin(2 * Math.PI * 140 * h * at) / h;
    return 0.12 * sum * (0.6 + 0.4 * Math.sin(at * 17));
  });
}

/**
 * A server and a network of this test's own, with a clock to match: pages
 * join, and `run` lets time pass for all of them.
 */
function world(network: Network, { direct = true } = {}) {
  let now = 0;
  let net = network;
  let relayed = 0;
  let straight = direct;
  const noise = random(99);
  const due: { at: number; act: () => void }[] = [];
  const after = (ms: number, act: () => void) => {
    const it = { at: now + ms, act };
    due.push(it);
    return () => {
      if (due.includes(it)) due.splice(due.indexOf(it), 1);
    };
  };
  /** Reaches the other end, or doesn't. */
  const carry = (act: () => void) => {
    if (noise() < (net.lost ?? 0)) return;
    after(net.ms + noise() * (net.wobble ?? 0), act);
  };

  interface Page {
    readonly call: OnCall;
    caller: Seated;
    line: LineEvents | null;
    /** Its ways' other ends, by seat. */
    readonly ways: Map<number, (bytes: Uint8Array) => void>;
    readonly seen: { whose: Whose; at: number; light: Light | null }[];
    readonly played: { seat: number; number: number; at: number }[];
    readonly does: { talks: boolean; sway: number };
    opened: number;
    /** Has hung up. */
    gone: boolean;
    /** How often its ways were looked for anew. */
    again: number;
    /** And how often it gave its place up with no line to say so by. */
    gaveUp: number;
  }
  const pages: Page[] = [];
  const bySeat = (seat: number) =>
    pages.find((page) => page.caller.seat === seat && page.line);
  let seats = 0;
  let serving = true;

  const say = (page: Page, signal: CallSignal) => {
    const { line } = page;
    after(net.ms, () => {
      if (page.line === line) line?.said(signal);
    });
  };
  const tellAll = () => {
    const people = pages.filter((it) => it.line).map((it) => it.caller);
    for (const page of pages) {
      if (page.line) {
        say(page, { type: 'people', people, ringing: [], seconds: now / 1000 });
      }
    }
  };
  const close = (page: Page, why: CallEnd | null) => {
    const { line } = page;
    page.line = null;
    if (line) after(net.ms, () => line.closed(why));
  };

  function join(name: string, does = { talks: true, sway: 6 }) {
    const pageNoise = random(name.length * 77 + 5);
    const page = {
      caller: { seat: -1, userId: name, muted: true, camera: false },
      line: null,
      ways: new Map(),
      seen: [],
      played: [],
      does,
      opened: 0,
      gone: false,
      again: 0,
      gaveUp: 0,
    } as unknown as Page;
    pages.push(page);
    const call = createCall(
      {
        now: () => now,
        after,
        look(light) {
          face(light, now / 1000, page.does.sway, pageNoise);
          return true;
        },
        play: (seat, number) => page.played.push({ seat, number, at: now }),
        giveUp: () => void page.gaveUp++,
        openLine(seat, events) {
          page.opened++;
          after(net.ms * 2, () => {
            if (!serving) return events.closed(null);
            if (page.gone) return events.closed('ended');
            page.line = events;
            if (seat === null || seat !== page.caller.seat) {
              page.caller = { ...page.caller, seat: seats++ };
            }
            say(page, { type: 'welcome', seat: page.caller.seat, stun: null });
            tellAll();
          });
          return {
            say(said: CallSaid) {
              after(net.ms, () => {
                if (page.line !== events) return;
                if (said.type === 'to') {
                  const to = bySeat(said.seat);
                  const { seat } = page.caller;
                  if (to) say(to, { type: 'from', seat, said: said.said });
                } else if (said.type === 'showing') {
                  const { muted, camera } = said;
                  page.caller = { ...page.caller, muted, camera };
                  tellAll();
                }
              });
            },
            pass(to, packet) {
              relayed++;
              const { seat } = page.caller;
              carry(() => carry(() => bySeat(to)?.line?.packet(seat, packet)));
            },
            // Hung up: the server doesn't keep their place.
            close() {
              if (page.line === events) page.line = null;
              page.gone = true;
            },
            drop() {
              if (page.line === events) page.line = null;
            },
          };
        },
        openWay: (offers, _stun, events) => {
          // Its other end is whichever page says the word back.
          const tell = (words: Words) => events.say(JSON.stringify(words));
          if (offers) after(300, () => tell({ hello: page.caller.seat }));
          let to: Page | undefined;
          return {
            hear(said) {
              const { hello, back } = JSON.parse(said) as Words;
              to = bySeat(hello ?? back ?? -1) || undefined;
              // What they send this way comes here.
              to?.ways.set(page.caller.seat, events.packet);
              if (hello !== undefined) tell({ back: page.caller.seat });
            },
            send(packet) {
              if (!to || !straight) return false;
              const deliver = page.ways.get(to.caller.seat);
              carry(() => deliver?.(packet));
              return true;
            },
            again: () => void page.again++,
            close: () => undefined,
          };
        },
      },
      { muted: false, camera: true }
    );
    Object.assign(page, { call });
    call.watch((whose, news) => {
      if (news === 'talking') return;
      const light = call.picture(whose);
      page.seen.push({ whose, at: now, light: light && light.slice() });
    });
    return page;
  }

  const isDue = (it: { at: number }) => it.at <= now;
  function moment(page: Page, i: number) {
    if ((now + i * 41) % PACKET_MS !== 0) return;
    page.call.tick(voice(now / 1000 + i, page.does.talks));
  }

  /** Lets so many seconds pass, every page making its moments, not quite in step. */
  function run(seconds: number) {
    const end = now + seconds * 1000;
    while (now < end) {
      now++;
      pages.forEach(moment);
      const ready = due.filter(isDue);
      for (const it of ready) due.splice(due.indexOf(it), 1);
      for (const it of ready) it.act();
      // The server's beat.
      if (now % 5000 === 0) {
        for (const page of pages) if (page.line) say(page, { type: 'beat' });
      }
    }
  }
  return {
    join,
    run,
    pages,
    close,
    now: () => now,
    relayed: () => relayed,
    change: (to: Partial<Network>) => void (net = { ...net, ...to }),
    straight: (on: boolean) => void (straight = on),
    serve: (on: boolean) => void (serving = on),
    leave(page: { call: OnCall }) {
      page.call.leave();
      const it = pages.find((other) => other.call === page.call);
      if (it) it.line = null;
      tellAll();
    },
  };
}
type Joined = ReturnType<ReturnType<typeof world>['join']>;

/** How often someone's new picture came, a second, since `from`. */
const pictures = (page: Joined, whose: Whose, from: number, to: number) =>
  page.seen.filter(
    (it) => it.whose === whose && it.light && it.at > from && it.at <= to
  ).length /
  ((to - from) / 1000);
/** The longest it stood still. */
const freeze = (page: Joined, whose: Whose, from: number, to: number) => {
  const times = page.seen
    .filter((it) => it.whose === whose && it.at > from && it.at <= to)
    .map((it) => it.at);
  return Math.max(
    ...[from, ...times].map((at, i, all) => (all[i + 1] ?? to) - at)
  );
};
/** How like the face as it was then the last picture of it is, in decibels. */
function likeness(page: Joined, whose: Whose, of: Joined) {
  const last = page.seen.filter((it) => it.whose === whose && it.light).at(-1);
  const mine = of.seen.filter((it) => it.whose === 'mine' && it.light);
  // It was made a little before it came: the nearest of its latest.
  return Math.max(
    ...mine.slice(-8).map(({ light }) => {
      const error = (light as Light).reduce(
        (sum, v, i) => sum + (v - (last?.light?.[i] ?? 0)) ** 2,
        0
      );
      return 10 * Math.log10((255 ** 2 * (light as Light).length) / error);
    })
  );
}

// Whole calls, coded for real in simulated time: seconds of work, and twice as
// many on a slow machine. Nothing here waits, so a limit catches nothing.
describe('a call', { timeout: 60_000 }, () => {
  it('shows and plays each to the other, straight there, for next to nothing', () => {
    const net = world({ ms: 40, wobble: 15 });
    const ada = net.join('ada');
    net.run(1);
    const bob = net.join('bob');
    net.run(5);
    const relayed = net.relayed();
    const from = net.now();
    net.run(10);

    for (const [page, other] of [
      [ada, bob],
      [bob, ada],
    ] as const) {
      const { seat } = other.caller;
      expect(page.call.state()).toMatchObject({
        over: null,
        connected: true,
        people: [{ seat, here: true, camera: true, muted: false }],
      });
      expect(pictures(page, seat, from, net.now())).toBeGreaterThan(7);
      expect(freeze(page, seat, from, net.now())).toBeLessThan(500);
      expect(likeness(page, seat, other)).toBeGreaterThan(26);
      expect(page.played.filter((it) => it.at > from).length).toBeGreaterThan(
        50
      );
      // Under 20 kbit/s each way, all that carries it included.
      expect(page.call.cost().up).toBeLessThan(2500);
      expect(page.call.cost().down).toBeLessThan(2500);
    }
    // Once there's a way, the server carries none of it.
    expect(net.relayed()).toBe(relayed);
  });

  it('starts through the server, and goes on so if there is no other way', () => {
    const net = world({ ms: 40 }, { direct: false });
    const [ada, bob] = [net.join('ada'), net.join('bob')];
    net.run(1.2);
    expect(ada.call.picture(bob.caller.seat)).not.toBeNull();
    net.run(6);
    const from = net.now();
    net.run(5);
    expect(pictures(ada, bob.caller.seat, from, net.now())).toBeGreaterThan(7);
    expect(net.relayed()).toBeGreaterThan(80);
  });

  it('goes back to the server when the way is gone, and leaves it again', () => {
    const net = world({ ms: 30 });
    const [ada, bob] = [net.join('ada'), net.join('bob')];
    net.run(5);
    net.straight(false);
    const from = net.now();
    net.run(5);
    expect(freeze(ada, bob.caller.seat, from, net.now())).toBeLessThan(500);
    net.straight(true);
    net.run(3);
    const relayed = net.relayed();
    net.run(2);
    expect(net.relayed()).toBe(relayed);
  });

  it('gets by on a network that loses one packet in ten', () => {
    const net = world({ ms: 60, wobble: 60, lost: 0.1 });
    const [ada, bob] = [net.join('ada'), net.join('bob')];
    net.run(6);
    const from = net.now();
    net.run(20);
    const { seat } = bob.caller;
    expect(pictures(ada, seat, from, net.now())).toBeGreaterThan(5);
    expect(freeze(ada, seat, from, net.now())).toBeLessThan(1500);
    expect(likeness(ada, seat, bob)).toBeGreaterThan(24);
    // Nearly every word comes, said twice.
    const said = ada.played.filter((it) => it.at > from).map((it) => it.number);
    const most = new Set(said).size;
    expect(said.length).toBe(ada.played.filter((it) => it.at > from).length);
    expect(most).toBeGreaterThan(20 * (1000 / PACKET_MS) * 0.66 * 0.93);
    expect(ada.call.cost().up).toBeLessThan(3000);
  });

  it('sends nothing but that it is there, of someone silent and unseen', () => {
    const net = world({ ms: 40 });
    const [ada, bob] = [net.join('ada'), net.join('bob')];
    for (const page of [ada, bob]) {
      page.does.talks = false;
      page.call.show({ camera: false });
    }
    net.run(10);
    expect(ada.call.cost().up).toBeLessThan(160);
    expect(ada.call.state().people[0]).toMatchObject({ here: true });
    expect(ada.call.picture(bob.caller.seat)).toBeNull();
  });

  it('stops hearing whoever mutes, and seeing whoever covers their camera', () => {
    const net = world({ ms: 40 });
    const [ada, bob] = [net.join('ada'), net.join('bob')];
    net.run(4);
    expect(ada.call.talking(bob.caller.seat)).toBe(true);
    bob.call.show({ muted: true, camera: false });
    net.run(1);
    expect(ada.call.talking(bob.caller.seat)).toBe(false);
    const played = ada.played.length;
    net.run(3);
    expect(ada.played).toHaveLength(played);
    expect(ada.call.picture(bob.caller.seat)).toBeNull();
    expect(
      ada.seen.filter((it) => it.whose !== 'mine').at(-1)?.light
    ).toBeNull();
    expect(ada.call.state().people[0]).toMatchObject({
      muted: true,
      camera: false,
      here: true,
    });

    bob.call.show({ camera: true });
    net.run(1);
    expect(ada.call.picture(bob.caller.seat)).not.toBeNull();
  });

  it('shows everyone in a group to everyone, whoever comes when', () => {
    const net = world({ ms: 50, wobble: 20, lost: 0.01 });
    const pages = [net.join('ada'), net.join('bob')];
    net.run(4);
    pages.push(net.join('cyd'), net.join('dee'));
    net.run(6);
    const from = net.now();
    net.run(6);
    for (const page of pages) {
      expect(page.call.state().people).toHaveLength(3);
      for (const other of pages) {
        if (other === page) continue;
        const { seat } = other.caller;
        expect(pictures(page, seat, from, net.now())).toBeGreaterThan(5);
      }
      expect(page.call.cost().up).toBeLessThan(6500);
    }
    net.leave(pages.pop() as Joined);
    net.run(1);
    expect(pages[0]?.call.state().people).toHaveLength(2);
  });

  it('finds its way back after losing its line, on the seat it had', () => {
    const net = world({ ms: 40 });
    const [ada, bob] = [net.join('ada'), net.join('bob')];
    net.run(4);
    const { seat } = ada.caller;
    net.serve(false);
    net.close(ada, null);
    net.run(4);
    // Straight to each other, they never noticed.
    expect(ada.call.state()).toMatchObject({ over: null, connected: false });
    const from = net.now();
    net.serve(true);
    net.run(4);
    expect(ada.call.state().connected).toBe(true);
    expect(ada.caller.seat).toBe(seat);
    expect(freeze(bob, seat, from, net.now())).toBeLessThan(500);
    // What they said meanwhile of how to meet never got there.
    expect(ada.again).toBe(1);
  });

  it('gives up once it has had no line for long, and says so', () => {
    const net = world({ ms: 40 });
    const [ada] = [net.join('ada'), net.join('bob')];
    net.run(3);
    net.serve(false);
    net.close(ada, null);
    net.run(26);
    expect(ada.call.state()).toMatchObject({ over: 'lost', people: [] });
    const { opened } = ada;
    net.run(5);
    expect(ada.opened).toBe(opened);
  });

  it('opens a new line when the old has gone quiet without closing', () => {
    const net = world({ ms: 40 });
    const [ada] = [net.join('ada'), net.join('bob')];
    net.run(3);
    ada.line = null; // The server's end is gone; nobody told the page.
    net.run(16);
    expect(ada.opened).toBe(2);
    expect(ada.call.state().connected).toBe(true);
  });

  it('is over when the server says why, and when we leave', () => {
    const net = world({ ms: 40 });
    const [ada, bob] = [net.join('ada'), net.join('bob')];
    net.run(3);
    net.close(ada, 'ended');
    bob.call.leave();
    net.run(1);
    expect(ada.call.state().over).toBe('ended');
    expect(bob.call.state().over).toBe('left');
    const { length } = ada.seen;
    net.run(1);
    expect(ada.seen).toHaveLength(length);
  });

  it('gives its place up when it hangs up with no line to say so by, and only then', () => {
    const net = world({ ms: 40 });
    const [ada, bob] = [net.join('ada'), net.join('bob')];
    net.run(3);
    bob.call.leave();
    expect(bob.gaveUp).toBe(0);
    net.serve(false);
    net.close(ada, null);
    net.run(1);
    ada.call.leave();
    ada.call.leave();
    expect(ada.gaveUp).toBe(1);
  });

  it('says when someone is no longer heard from', () => {
    const net = world({ ms: 40 });
    const [ada, bob] = [net.join('ada'), net.join('bob')];
    net.run(3);
    net.change({ lost: 1 });
    net.run(4);
    expect(ada.call.state().people[0]).toMatchObject({ here: false });
    net.change({ lost: 0 });
    net.run(2);
    expect(ada.call.state().people[0]).toMatchObject({ here: true });
    const from = net.now();
    net.run(2);
    expect(freeze(ada, bob.caller.seat, from, net.now())).toBeLessThan(700);
  });
});
