import { describe, expect, it } from 'vitest';
import {
  isNewsTo,
  isWrittenBy,
  MessageContent,
  MessageDraft,
  MessageId,
} from './message.js';
import { ok } from './result.js';
import { UserId } from './user.js';

describe('MessageContent.parse', () => {
  it('trims surrounding whitespace', () => {
    expect(MessageContent.parse('  hello \n')).toEqual({
      ok: true,
      value: 'hello',
    });
  });

  it('rejects blank messages', () => {
    expect(MessageContent.parse(' \n\t ')).toEqual({
      ok: false,
      error: {
        type: 'InvalidInput',
        field: 'content',
        reason: 'Message must not be blank',
      },
    });
  });

  it('accepts the maximum length and rejects one more', () => {
    const max = 'x'.repeat(MessageContent.MAX_LENGTH);
    expect(MessageContent.parse(max).ok).toBe(true);
    expect(MessageContent.parse(`${max}x`).ok).toBe(false);
  });
});

describe('MessageDraft.parse', () => {
  const id = '3f0e1c2a-9b4d-4c8e-a1f2-0123456789ab';

  it('takes words, under a chosen id or none', () => {
    expect(MessageDraft.parse({ content: ' hi ' })).toEqual(
      ok({ uploaded: null, id: undefined, content: 'hi' })
    );
    expect(MessageDraft.parse({ id, content: 'hi', uploaded: null })).toEqual(
      ok({ uploaded: null, id, content: 'hi' })
    );
  });

  it('takes an upload under its id, with words or without', () => {
    expect(MessageDraft.parse({ id, uploaded: 'movie' })).toEqual(
      ok({ uploaded: 'movie', id, content: null })
    );
    expect(
      MessageDraft.parse({ id, uploaded: 'sound', content: 'hi' })
    ).toEqual(ok({ uploaded: 'sound', id, content: 'hi' }));
  });

  it('refuses nothing at all, an upload without an id, and bad words or ids', () => {
    for (const [raw, field] of [
      [{}, 'content'],
      [{ id, content: null, uploaded: null }, 'content'],
      [{ uploaded: 'picture' }, 'id'],
      [{ content: 'hi', uploaded: 'picture' }, 'id'],
      [{ id, uploaded: 'picture', content: ' ' }, 'content'],
      [{ id: 'mine', content: 'hi' }, 'id'],
    ] as const) {
      expect(MessageDraft.parse(raw)).toMatchObject({
        ok: false,
        error: { type: 'InvalidInput', field },
      });
    }
  });
});

describe('whose a message is, and whom it is news to', () => {
  const [ada, bob, cyd] = ['ada', 'bob', 'cyd'].map(UserId) as [
    UserId,
    UserId,
    UserId
  ];

  it('is its sender’s, and news to everyone else', () => {
    const written = { senderId: ada, call: null };
    expect(isWrittenBy(written, ada)).toBe(true);
    expect(isNewsTo(written, ada)).toBe(false);
    expect(isWrittenBy(written, bob)).toBe(false);
    expect(isNewsTo(written, bob)).toBe(true);
  });

  it('is nobody’s when a call left it, and news to whoever missed the call', () => {
    const note = { senderId: ada, call: { seconds: 9, missedBy: [cyd] } };
    expect([ada, bob, cyd].map((who) => isWrittenBy(note, who))).toEqual([
      false,
      false,
      false,
    ]);
    expect([ada, bob, cyd].map((who) => isNewsTo(note, who))).toEqual([
      false,
      false,
      true,
    ]);
  });
});

describe('MessageId.parseChosen', () => {
  it('takes a version 4 UUID, as a browser makes them', () => {
    const id = '3f0e1c2a-9b4d-4c8e-a1f2-0123456789ab';
    expect(MessageId.parseChosen(id)).toEqual({ ok: true, value: id });
  });

  it('refuses anything else, the server’s own ids among them', () => {
    for (const raw of [
      '',
      'cmh5x2k7f0000abcd1234efgh',
      '3F0E1C2A-9B4D-4C8E-A1F2-0123456789AB',
      '3f0e1c2a-9b4d-1c8e-a1f2-0123456789ab',
      '3f0e1c2a-9b4d-4c8e-c1f2-0123456789ab',
      ' 3f0e1c2a-9b4d-4c8e-a1f2-0123456789ab',
      '3f0e1c2a9b4d4c8ea1f20123456789ab',
    ]) {
      expect(MessageId.parseChosen(raw).ok, raw).toBe(false);
    }
  });
});
