import { once } from 'node:events';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { expect, it } from 'vitest';
import { refuse } from './upgrades.js';

it('lets a refused stream go once it’s answered, whether or not the other end does', async () => {
  // As Node's HTTP server takes them: each end closes its own side.
  const server = createServer({ allowHalfOpen: true }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const page = connect({ port, host: '127.0.0.1', allowHalfOpen: true });
  const [stream] = (await once(server, 'connection')) as [Socket];
  let answer = '';
  page.on('data', (data) => (answer += data));
  const answered = once(page, 'end');

  const gone = once(stream, 'close');
  refuse(stream, 404);
  await gone;
  await answered;
  expect(answer).toMatch(/^HTTP\/1\.1 404 Not Found\r\n/);

  page.destroy();
  server.close();
});
