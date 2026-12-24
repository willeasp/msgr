import { describe, expect, it } from 'vitest';
import {
  CallId,
  callNote,
  CallSaid,
  declineCall,
  isOver,
  joinCall,
  leaveCall,
  MAX_CALL_PEOPLE,
  noteWords,
  startCall,
  stopRinging,
  type Call,
} from './call.js';
import { ChatId, type ChannelName, type Chat } from './chat.js';
import { UserId } from './user.js';

const [ada, bob, cyd] = ['ada', 'bob', 'cyd'].map(UserId) as [
  UserId,
  UserId,
  UserId
];
const direct: Chat = {
  kind: 'direct',
  id: ChatId('direct'),
  participantIds: [ada, bob],
};
const group: Chat = {
  kind: 'group',
  id: ChatId('group'),
  title: 'Weekend',
  participantIds: [ada, bob, cyd],
};
const channel: Chat = {
  kind: 'channel',
  id: ChatId('channel'),
  name: 'general' as ChannelName,
  participantIds: [ada, bob, cyd],
};

const at = (seconds: number) => new Date(seconds * 1000);
const start = (chat: Chat, by = ada): Call => {
  const call = startCall(chat, by, CallId('call'));
  if (!call.ok) throw new Error('No call');
  return call.value;
};
const join = (call: Call, person: UserId, seconds = 5): Call => {
  const joined = joinCall(call, person, at(seconds));
  if (!joined.ok) throw new Error(joined.error);
  return joined.value;
};

describe('starting a call', () => {
  it('rings for everyone else in a direct or a group chat', () => {
    expect(start(direct)).toMatchObject({ people: [ada], ringing: [bob] });
    expect(start(group, bob)).toMatchObject({
      people: [bob],
      ringing: [ada, cyd],
    });
  });

  it('rings for nobody in a channel', () => {
    expect(start(channel)).toMatchObject({ people: [ada], ringing: [] });
  });

  it('needs somebody to call', () => {
    const self: Chat = {
      kind: 'self',
      id: ChatId('self'),
      participantIds: [ada],
    };
    expect(startCall(self, ada, CallId('call')).ok).toBe(false);
  });
});

describe('joining', () => {
  it('answers it, once, and stops it ringing for whoever joined', () => {
    const answered = join(start(group), bob, 5);
    expect(answered).toMatchObject({
      people: [ada, bob],
      ringing: [cyd],
      answeredAt: at(5),
    });
    expect(join(answered, cyd, 9).answeredAt).toEqual(at(5));
  });

  it('changes nothing for someone already in it', () => {
    const call = start(direct);
    expect(join(call, ada)).toBe(call);
  });

  it('is for as many as fit', () => {
    let call = start(channel);
    for (let i = 1; i < MAX_CALL_PEOPLE; i++) call = join(call, UserId(`${i}`));
    expect(joinCall(call, bob, at(1))).toEqual({ ok: false, error: 'full' });
    expect(join(call, ada)).toBe(call);
  });
});

describe('leaving', () => {
  it('ends a call between two, whoever goes', () => {
    const call = join(start(direct), bob);
    expect(isOver(call)).toBe(false);
    expect(isOver(leaveCall(call, ada))).toBe(true);
    expect(isOver(leaveCall(call, bob))).toBe(true);
    // Whoever started it, before anyone answered.
    expect(isOver(leaveCall(start(direct), ada))).toBe(true);
  });

  it('ends any other once the last has gone', () => {
    const alone = leaveCall(join(start(group), bob), ada);
    expect(alone).toMatchObject({ people: [bob], ringing: [cyd] });
    expect(isOver(alone)).toBe(false);
    expect(isOver(leaveCall(alone, bob))).toBe(true);
  });

  it('is nothing for someone who is not in it', () => {
    const call = start(direct);
    expect(leaveCall(call, bob)).toBe(call);
  });
});

describe('declining', () => {
  it('ends a call between two, which they then haven’t missed', () => {
    const declined = declineCall(start(direct), bob);
    expect(isOver(declined)).toBe(true);
    expect(declined.missedBy).toEqual([]);
  });

  it('only stops it ringing for one of a group', () => {
    const declined = declineCall(start(group), bob);
    expect(declined).toMatchObject({
      people: [ada],
      ringing: [cyd],
      missedBy: [cyd],
    });
    expect(isOver(declined)).toBe(false);
  });

  it('is nothing for someone it does not ring for, in the call or not', () => {
    const call = join(start(direct), bob);
    expect(declineCall(call, bob)).toBe(call);
    expect(declineCall(call, cyd)).toBe(call);
  });
});

describe('ringing out', () => {
  it('ends an unanswered call between two', () => {
    expect(isOver(start(direct))).toBe(false);
    expect(isOver(stopRinging(start(direct)))).toBe(true);
  });

  it('leaves an answered call, or a group’s, going without the ringing', () => {
    const answered = join(start(direct), bob);
    expect(stopRinging(answered)).toEqual(answered);
    const quiet = stopRinging(start(group));
    expect(quiet).toMatchObject({ people: [ada], ringing: [] });
    expect(isOver(quiet)).toBe(false);
  });
});

describe('the note a call leaves', () => {
  it('says how long it lasted from when it was answered', () => {
    const call = join(start(direct), bob, 5);
    expect(callNote(call, at(65))).toEqual({ seconds: 60, missedBy: [] });
    // Never nothing: an answered call isn't a missed one.
    expect(callNote(call, at(5))).toMatchObject({ seconds: 1 });
  });

  it('says it was missed when nobody answered', () => {
    expect(callNote(start(direct), at(45))).toEqual({
      seconds: null,
      missedBy: [bob],
    });
    expect(callNote(start(group), at(45))).toEqual({
      seconds: null,
      missedBy: [bob, cyd],
    });
  });

  it('says who missed it: whoever it rang for that neither answered nor turned it down', () => {
    const answered = join(start(group), bob);
    expect(callNote(stopRinging(answered), at(65))?.missedBy).toEqual([cyd]);
    expect(callNote(declineCall(answered, cyd), at(65))?.missedBy).toEqual([]);
    expect(callNote(join(start(channel), bob), at(65))?.missedBy).toEqual([]);
  });

  it('is none for a channel’s that nobody joined: it never rang', () => {
    expect(callNote(start(channel), at(45))).toBeNull();
  });
});

describe('what a note says', () => {
  it('rounds to what people would say', () => {
    const words = [null, 1, 59, 60, 89, 725, 3569, 3600, 3900, 7170].map(
      (seconds) => noteWords({ seconds })
    );
    expect(words).toEqual([
      'Missed call',
      'Call, 1 sec',
      'Call, 59 sec',
      'Call, 1 min',
      'Call, 1 min',
      'Call, 12 min',
      'Call, 59 min',
      'Call, 1 hr',
      'Call, 1 hr 5 min',
      'Call, 2 hr',
    ]);
  });
});

describe('what comes up a line', () => {
  it('is something to another page, how they show themselves, or a beat', () => {
    const to = { type: 'to', seat: 3, said: 'anything' };
    const showing = { type: 'showing', muted: true, camera: false };
    expect(CallSaid.parse({ ...to, more: 1 })).toEqual(to);
    expect(CallSaid.parse({ ...showing, more: 1 })).toEqual(showing);
    expect(CallSaid.parse({ type: 'beat' })).toEqual({ type: 'beat' });
  });

  it('is nothing if it is anything else', () => {
    for (const junk of [
      null,
      7,
      'beat',
      [],
      { type: 'welcome', seat: 1 },
      { type: 'to', seat: 256, said: '' },
      { type: 'to', seat: '1', said: '' },
      { type: 'to', seat: 1, said: { any: 'thing' } },
      { type: 'to', seat: 1 },
      { type: 'showing', muted: 1, camera: false },
    ]) {
      expect(CallSaid.parse(junk)).toBeNull();
    }
  });
});
