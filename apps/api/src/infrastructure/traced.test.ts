import { trace } from '@opentelemetry/api';
import { afterAll, describe, expect, it } from 'vitest';
import { unavailable } from '../domain/errors.js';
import { err, ok } from '../domain/result.js';
import { recordTelemetry } from '../testing/telemetry.js';
import { traced } from './traced.js';

describe('traced', () => {
  const telemetry = recordTelemetry();
  afterAll(() => telemetry.stop());

  const giphy = traced('giphy', {
    search: async (words: string) =>
      words === 'busy' ? err(unavailable('GIPHY', true)) : ok(words.length),
    file: async (url: string): Promise<string> => {
      throw new TypeError(`Lost ${url}`);
    },
  });

  it('gives back exactly what the port did, and says how it went, never what', async () => {
    expect(await giphy.search('cats')).toEqual(ok(4));
    expect(await giphy.search('busy')).toEqual(err(unavailable('GIPHY', true)));
    await expect(giphy.file('a-secret')).rejects.toThrow('Lost a-secret');

    expect(await telemetry.metric('msgr.port.duration')).toMatchObject([
      { attributes: { port: 'giphy', operation: 'search' }, value: 1 },
      {
        attributes: {
          port: 'giphy',
          operation: 'search',
          'error.type': 'Unavailable',
        },
        value: 1,
      },
      {
        attributes: {
          port: 'giphy',
          operation: 'file',
          'error.type': 'TypeError',
        },
        value: 1,
      },
    ]);
    const sent = await telemetry.everything();
    expect(sent).not.toContain('cats');
    expect(sent).not.toContain('a-secret');
  });

  it('says which of its own words meant it failed, and no other', async () => {
    const mail = traced(
      'mail',
      {
        send: async (to: string) => (to === 'ada@example' ? 'refused' : to),
        push: async (to: string) => ok(to),
      },
      ['refused', 'gone']
    );
    expect(await mail.send('ada@example')).toBe('refused');
    await mail.send('ada@example.com');
    expect(await mail.push('gone')).toEqual(ok('gone'));
    await mail.push('ada-phone');

    const sent = (await telemetry.metric('msgr.port.duration')).filter(
      ({ attributes }) => attributes['port'] === 'mail'
    );
    expect(
      sent.map(({ attributes }) => [
        attributes['operation'],
        attributes['error.type'],
      ])
    ).toEqual([
      ['send', 'refused'],
      ['send', undefined],
      ['push', 'gone'],
      ['push', undefined],
    ]);
    expect(await telemetry.everything()).not.toContain('ada');
  });

  it("is a span of the request it's part of, and none outside one or once it's answered", async () => {
    expect(await telemetry.spans()).toEqual([]);

    await trace.getTracer('test').startActiveSpan('request', async (parent) => {
      await giphy.search('cats');
      parent.end();
      await giphy.search('dogs');
    });

    const [search, parent, ...later] = await telemetry.spans();
    expect(later).toEqual([]);
    expect(search?.name).toBe('giphy.search');
    expect(search?.parentSpanContext?.spanId).toBe(
      parent?.spanContext().spanId
    );
  });
});
