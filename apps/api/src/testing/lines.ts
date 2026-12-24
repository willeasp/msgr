import { CALL_VERSION, type CallSignal } from '@msgr/media';
import { WebSocket } from 'ws';

/** Someone's end of a line to a call: what came down it, in order, as it comes. */
export class Page {
  readonly socket: WebSocket;
  readonly closed: Promise<{ code: number; reason: string }>;
  #came: (CallSignal | Buffer)[] = [];
  #waiting: (() => void) | null = null;

  /** Opens a line to the call on the server whose GraphQL is at `url`. */
  constructor(
    url: string,
    callId: string,
    headers: Record<string, string>,
    query = `version=${CALL_VERSION}`
  ) {
    const address = url.replace(/^http/, 'ws').replace(/graphql$/, 'calls');
    this.socket = new WebSocket(`${address}/${callId}?${query}`, { headers });
    this.closed = new Promise((resolve) =>
      this.socket.once('close', (code, reason) =>
        resolve({ code, reason: reason.toString() })
      )
    );
    this.socket.on('error', () => undefined);
    this.socket.on('message', (data: Buffer, isBinary) => {
      this.#came.push(isBinary ? data : JSON.parse(data.toString()));
      this.#waiting?.();
    });
  }

  /** The next thing to come that `is` what's waited for; what came before it is gone. */
  async next<T extends CallSignal | Buffer>(
    is: (it: CallSignal | Buffer) => it is T
  ): Promise<T> {
    for (;;) {
      for (let it = this.#came.shift(); it; it = this.#came.shift()) {
        if (is(it)) return it;
      }
      await new Promise<void>((resolve) => (this.#waiting = resolve));
    }
  }

  signal = <T extends CallSignal['type']>(type: T) =>
    this.next(
      (it): it is Extract<CallSignal, { type: T }> =>
        !Buffer.isBuffer(it) && it.type === type
    );
  packet = async () => [...(await this.next((it) => Buffer.isBuffer(it)))];
  say = (said: unknown) => this.socket.send(JSON.stringify(said));
}
