import { describe, expect, it } from 'vitest';
import {
  mediaPartOf,
  MessageBody,
  MessageContent,
  MessageDraft,
  MessageId,
} from './message.js';
import type { Movie } from './movie.js';
import type { Picture } from './picture.js';
import type { Sound } from './sound.js';
import { ok } from './result.js';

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

describe('MessageBody.ofParts', () => {
  const text = 'Hello' as MessageContent;
  const picture = {
    width: 1,
    height: 1,
    deflated: new Uint8Array(),
  } as Picture;
  const movie = {
    width: 1,
    height: 1,
    frames: 1,
    coded: new Uint8Array(),
  } as Movie;
  const sound = { frames: 2, coded: new Uint8Array() } as Sound;
  const none = { picture: null, movie: null, sound: null };

  it('takes text, a picture, a movie or a sound, or text with one of them', () => {
    expect(MessageBody.ofParts(text, null, null, null)).toEqual({
      content: text,
      ...none,
    });
    for (const content of [null, text]) {
      const of = { content, ...none };
      expect(MessageBody.ofParts(content, picture, null, null)).toEqual({
        ...of,
        picture,
      });
      expect(MessageBody.ofParts(content, null, movie, null)).toEqual({
        ...of,
        movie,
      });
      expect(MessageBody.ofParts(content, null, null, sound)).toEqual({
        ...of,
        sound,
      });
    }
  });

  it('is null for nothing at all, and for two things attached', () => {
    expect(MessageBody.ofParts(null, null, null, null)).toBeNull();
    for (const content of [null, text]) {
      expect(MessageBody.ofParts(content, picture, movie, null)).toBeNull();
      expect(MessageBody.ofParts(content, picture, null, sound)).toBeNull();
      expect(MessageBody.ofParts(content, null, movie, sound)).toBeNull();
      expect(MessageBody.ofParts(content, picture, movie, sound)).toBeNull();
    }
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

describe('mediaPartOf', () => {
  const text = 'hi' as MessageContent;
  it('names the part with bytes of its own, if any', () => {
    const none = { picture: null, movie: null, sound: null };
    expect(mediaPartOf({ content: text, ...none })).toBeNull();
    expect(
      mediaPartOf({ content: null, ...none, picture: { width: 1, height: 1 } })
    ).toBe('picture');
    expect(
      mediaPartOf({
        content: text,
        ...none,
        movie: { width: 1, height: 1, frames: 1 },
      })
    ).toBe('movie');
    expect(mediaPartOf({ content: null, ...none, sound: { frames: 2 } })).toBe(
      'sound'
    );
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
