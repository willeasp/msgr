/*
 * Puts the dashboard and the alerts in Grafana, over whatever was there:
 *
 *   GRAFANA_URL=https://you.grafana.net GRAFANA_TOKEN=… ALERT_EMAIL=you@… npm run grafana
 *
 * The token is a service account's, an Editor's. ALERT_EMAIL is needed only the
 * first time, or to change it. Without any of them it's the local Grafana in
 * docs/observability.md. Change the files here, not Grafana: running this again
 * replaces what was changed there.
 */
import { alerts } from './alerts.mjs';
import { dashboard } from './dashboard.mjs';

const FOLDER = 'msgr';
const RECEIVER = 'Msgr';

const {
  GRAFANA_URL = 'http://localhost:3000',
  GRAFANA_TOKEN,
  ALERT_EMAIL,
} = process.env;
const grafana = new URL(GRAFANA_URL);
const isLocal = grafana.hostname === 'localhost';
if (!isLocal && !GRAFANA_TOKEN) {
  console.error('Set GRAFANA_TOKEN too: a service account’s, an Editor’s.');
  process.exit(1);
}

// Grafana Cloud's data sources have the same names for everyone.
const sources = grafana.hostname.endsWith('.grafana.net')
  ? {
      prometheus: 'grafanacloud-prom',
      loki: 'grafanacloud-logs',
      tempo: 'grafanacloud-traces',
    }
  : { prometheus: 'prometheus', loki: 'loki', tempo: 'tempo' };

/** Asks Grafana; anything but success, or a status in `fine`, ends the run. */
async function ask(method, path, body, fine = []) {
  const response = await fetch(new URL(path, grafana), {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: GRAFANA_TOKEN
        ? `Bearer ${GRAFANA_TOKEN}`
        : `Basic ${btoa('admin:admin')}`,
      // So they can still be tried out in Grafana itself.
      'X-Disable-Provenance': 'true',
    },
    body: JSON.stringify(body),
  });
  if (!response.ok && !fine.includes(response.status)) {
    console.error(
      `${method} ${path}: ${response.status} ${await response.text()}`
    );
    process.exit(1);
  }
  return response;
}

const shown = dashboard(sources);
const exists = [409, 412];
await ask('POST', '/api/folders', { uid: FOLDER, title: 'Msgr' }, exists);
await ask('POST', '/api/dashboards/db', {
  dashboard: shown,
  folderUid: FOLDER,
  overwrite: true,
});

const contacts = '/api/v1/provisioning/contact-points';
const told = await ask('GET', `${contacts}?name=${RECEIVER}`);
const isTold = (await told.json()).length > 0;
const address = ALERT_EMAIL ?? (isLocal ? 'nobody@localhost' : null);
if (!isTold && !address) {
  console.error('Set ALERT_EMAIL too: whom the alerts should tell.');
  process.exit(1);
}
if (address) {
  const contact = {
    uid: 'msgr-email',
    name: RECEIVER,
    type: 'email',
    settings: { addresses: address, singleEmail: true },
  };
  await (isTold
    ? ask('PUT', `${contacts}/${contact.uid}`, contact)
    : ask('POST', contacts, contact));
}
await ask(
  'PUT',
  `/api/v1/provisioning/folder/${FOLDER}/rule-groups/msgr`,
  alerts(sources, { folder: FOLDER, receiver: RECEIVER, dashboard: shown })
);

console.log(`Done: ${new URL('/d/msgr', grafana)}`);
