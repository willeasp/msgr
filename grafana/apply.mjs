/*
 * Puts the dashboard and the alerts in Grafana, over whatever was there:
 *
 *   GRAFANA_URL=https://you.grafana.net GRAFANA_TOKEN=… ALERT_EMAIL=you@… npm run grafana
 *
 * The token is a service account's, an Editor's. Without any of them it's the
 * local Grafana in docs/observability.md. Change the files here, not
 * Grafana: running this again replaces what was changed there.
 */
import { alerts } from './alerts.mjs';
import { dashboard } from './dashboard.mjs';

const FOLDER = 'msgr';
const RECEIVER = 'Msgr';

const {
  GRAFANA_URL = 'http://localhost:3000',
  GRAFANA_TOKEN,
  ALERT_EMAIL = 'nobody@localhost',
} = process.env;
const grafana = new URL(GRAFANA_URL);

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

const contact = {
  uid: 'msgr-email',
  name: RECEIVER,
  type: 'email',
  settings: { addresses: ALERT_EMAIL, singleEmail: true },
};
const contacts = '/api/v1/provisioning/contact-points';
const known = await ask('PUT', `${contacts}/${contact.uid}`, contact, [404]);
if (known.status === 404) await ask('POST', contacts, contact);
await ask(
  'PUT',
  `/api/v1/provisioning/folder/${FOLDER}/rule-groups/msgr`,
  alerts(sources, { folder: FOLDER, receiver: RECEIVER, dashboard: shown })
);

console.log(`Done: ${new URL('/d/msgr', grafana)}`);
