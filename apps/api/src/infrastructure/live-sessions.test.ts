import { describe, expect, it, vi } from 'vitest';
import { UserId } from '../domain/user.js';
import { createMemoryLiveSessions } from './live-sessions.js';

const ada = UserId('ada');
const grace = UserId('grace');

describe('live sessions', () => {
  it("closes all of someone's, once, and nobody else's", () => {
    const live = createMemoryLiveSessions();
    const [phone, laptop, other] = [vi.fn(), vi.fn(), vi.fn()];
    live.hold(ada, phone);
    live.hold(ada, laptop);
    live.hold(grace, other);

    live.end(ada);
    live.end(ada);

    expect(phone).toHaveBeenCalledTimes(1);
    expect(laptop).toHaveBeenCalledTimes(1);
    expect(other).not.toHaveBeenCalled();
  });

  it('leaves alone what was let go of, and what is held anew', () => {
    const live = createMemoryLiveSessions();
    const [before, after] = [vi.fn(), vi.fn()];
    const release = live.hold(ada, before);
    live.end(ada);
    live.hold(ada, after);

    release();
    live.end(ada);

    expect(before).toHaveBeenCalledTimes(1);
    expect(after).toHaveBeenCalledTimes(1);

    const gone = vi.fn();
    live.hold(ada, gone)();
    live.end(ada);
    expect(gone).not.toHaveBeenCalled();
  });
});
