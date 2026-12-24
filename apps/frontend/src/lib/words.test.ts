import { expect, it } from 'vitest';
import { capital } from './words';

it('capitalizes a word', () => {
  expect(capital('picture')).toBe('Picture');
  expect(capital('')).toBe('');
});
