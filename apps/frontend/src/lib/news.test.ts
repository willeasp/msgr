import { expect, it } from 'vitest';
import { isNews, isWrittenBy } from './news';

const [ada, bob] = [{ id: 'ada' }, { id: 'bob' }];

it('is news what others wrote, not what the viewer did', () => {
  expect(isNews({ sender: bob, call: null }, 'ada')).toBe(true);
  expect(isNews({ sender: ada, call: null }, 'ada')).toBe(false);
});

it('is news that the viewer missed a call, whoever called, and no other call’s note', () => {
  expect(isNews({ sender: bob, call: { missed: true } }, 'ada')).toBe(true);
  expect(isNews({ sender: bob, call: { missed: false } }, 'ada')).toBe(false);
  expect(isNews({ sender: ada, call: { missed: false } }, 'ada')).toBe(false);
});

it('is the viewer’s writing unless it’s a call’s note, though they called', () => {
  expect(isWrittenBy({ sender: ada, call: null }, 'ada')).toBe(true);
  expect(isWrittenBy({ sender: ada, call: { missed: false } }, 'ada')).toBe(
    false
  );
  expect(isWrittenBy({ sender: bob, call: null }, 'ada')).toBe(false);
});
