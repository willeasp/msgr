import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

/** Where the e2e's stand-in for Resend listens; the API's `RESEND_BASE_URL`. */
export const MAIL_SERVER = 'http://localhost:4101';

export interface SentMail {
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  readonly text: string;
}

/**
 * Takes mail as Resend's API does (`POST /emails`) and delivers it nowhere:
 * `GET /emails/<address>` is every mail sent there, oldest first.
 */
function serve() {
  const sent: SentMail[] = [];
  createServer(async (request, response) => {
    const answer = (status: number, body: unknown) =>
      response
        .writeHead(status, { 'content-type': 'application/json' })
        .end(JSON.stringify(body));

    if (request.method === 'POST' && request.url === '/emails') {
      let body = '';
      for await (const chunk of request) body += chunk;
      sent.push(JSON.parse(body) as SentMail);
      return answer(200, { id: String(sent.length) });
    }
    const to = decodeURIComponent(request.url?.split('/emails/')[1] ?? '');
    return answer(
      200,
      sent.filter((mail) => mail.to === to)
    );
  }).listen(Number(new URL(MAIL_SERVER).port), 'localhost');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) serve();
