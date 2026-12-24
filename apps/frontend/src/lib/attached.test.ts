import { describe, expect, it } from 'vitest';
import { attachedTo } from './attached';

describe('attachedTo', () => {
  it('says which of its fields a message has', () => {
    const none = { picture: null, movie: null, sound: null };
    const picture = { width: 1, height: 1 };
    const movie = { ...picture, frames: 2 };
    const sound = { frames: 3 };
    expect(attachedTo({ ...none, picture })).toEqual({
      kind: 'picture',
      picture,
    });
    expect(attachedTo({ ...none, movie })).toEqual({ kind: 'movie', movie });
    expect(attachedTo({ ...none, sound })).toEqual({ kind: 'sound', sound });
  });

  it('is null for words alone, whatever was selected', () => {
    expect(attachedTo({ picture: null, movie: null, sound: null })).toBeNull();
    expect(attachedTo({})).toBeNull();
  });
});
