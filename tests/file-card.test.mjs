// F-121: what the card of a file shows after the user changes computers.
// (Finding 13 of the second review of stage M1, and what the review of its fix found.)
// A message names a file by its path, and the same path is another file on another
// computer. `components/chat/FileCard.tsx` shows a ring while the file is on its way and
// does not take taps then, and shows a tick once it is here. What it shows comes from
// `useDownload(path)` of `hooks/useDownload.ts`: the download of that path from the
// computer that is selected now. A download from the computer the user left must not keep
// the card of another computer busy, or tick it.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { finding, restart, b64, random, sleep, until } from './support/harness.mjs';
import { startCloud, computer, ACCOUNT } from './support/fake-cloud.mjs';
import { publicKey } from './support/noise-ref.mjs';
import { directComputer, directPairing, stableId } from './support/bindings.mjs';
import { mount } from './support/hooks.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';

const keys = { 'dev-1': random(32), 'dev-2': random(32) };
const pcs = Object.fromEntries(Object.entries(keys).map(([id, key]) => [id, computer(key)]));
const device = (id) => ({ id, name: `PC ${id}`, online: true, pc_public_key: b64(publicKey(keys[id])) });
const PAIRINGS = { 'pair-1': 'dev-1', 'pair-2': 'dev-2' };
const server = await startCloud({
  api: ({ path }) => {
    if (path === '/v1/sessions') return { json: ACCOUNT };
    const claim = /^\/v1\/pairings\/([^/]+)\/claim$/.exec(path);
    if (claim) return { json: device(PAIRINGS[claim[1]]) };
    if (path === '/v1/devices') return { json: { devices: [device('dev-1'), device('dev-2')] } };
    return { json: {} };
  },
  relay: (socket, req) => {
    const id = new URL(req.url, 'http://relay').searchParams.get('device');
    if (!pcs[id]) return socket.close(4404, 'device_offline');
    pcs[id].accept(socket, req);
  },
});

// A computer on the local network, paired directly.
const LAN = await directComputer(() => ({ status: 200, body: JSON.stringify({ hostname: 'lan-pc', model: 'm', provider: 'p', version: '1' }) }));
/** The id the app has for each computer of the account: that of its key. Downloads are filed under it. */
const ID = Object.fromEntries(Object.entries(keys).map(([id, key]) => [id, stableId(key)]));

// The app, started anew for every test, with the user signed in and both computers scanned.
let app = null;
const views = [];
const auth = () => app.store.getState();
/** Waits for what the app started on its own. */
const idle = async () => {
  for (let quiet = 0, seen = -1; quiet < 8;) {
    await sleep(10);
    if (server.log.length === seen) quiet += 1;
    else [quiet, seen] = [0, server.log.length];
  }
};
const qr = (id) => `yuos://bind?p=${Object.keys(PAIRINGS).find((p) => PAIRINGS[p] === id)}&k=${b64(publicKey(keys[id]))}&t=${b64(random(32))}`;
beforeEach(async () => {
  for (const view of views.splice(0)) view.unmount();
  app?.cloud.closeRelay();
  keychain.reset();
  const load = restart();
  app = {
    store: (await load('stores/authStore.ts')).useAuthStore,
    cloud: await load('services/cloud.ts'),
    api: await load('services/api.ts'),
    transfers: await load('services/transfers.ts'),
    // Before the fix there is no such hook; the tests then fail where they mount it.
    hook: await load('hooks/useDownload.ts').catch(() => ({})),
    pairDirect: await directPairing(load),
  };
  await auth().restoreToken();
  await auth().signIn('user@example.test', 'pw');
  await auth().addComputer(qr('dev-1'));
  await auth().addComputer(qr('dev-2'));
  await idle();
});
after(() => {
  for (const view of views.splice(0)) view.unmount();
  app?.cloud.closeRelay();
  server.close();
  LAN.close();
});
/** Scans the code the computer on the local network shows and opens it. */
async function pairLan() {
  await auth().selectComputer(await app.pairDirect(LAN));
}

const PATH = '/home/user/report.txt';
/** What the card of `path` shows: the hook's value, kept up to date as a mounted card is. */
function card(path = PATH) {
  const view = mount(app.hook.useDownload, path);
  views.push(view);
  return view;
}
/** Puts a download of `path` into the store, as `open(path)` does while it works. */
const put = (download, path = PATH) => app.transfers.useTransferStore.setState((s) => ({ downloads: { ...s.downloads, [path]: download } }));
/** The name `open(path)` gives the computer that is selected now. */
const selected = () => app.api.requestsForCurrentComputer().computer;
const shows = (view, expected) => until(() => {
  try { assert.deepEqual(view.current, expected); return true; } catch { return false; }
}).catch(() => assert.deepEqual(view.current, expected));

finding('F-121', 'the card of a file shows the download from the selected computer', async () => {
  await auth().selectComputer(ID['dev-1']);
  assert.equal(selected(), ID['dev-1']);
  const view = card();
  assert.equal(view.current, undefined, 'a file that was never asked for has something to show');
  // A card that is already on the screen follows the download as it goes.
  for (const download of [
    { progress: 0, computer: ID['dev-1'] },
    { progress: 0.4, computer: ID['dev-1'] },
    { progress: 1, done: true, computer: ID['dev-1'] },
    { progress: 0, error: true, computer: ID['dev-1'] },
  ]) {
    put(download);
    await shows(view, download);
  }
  // So does one that comes onto the screen later.
  assert.deepEqual(card().current, { progress: 0, error: true, computer: ID['dev-1'] });
  assert.equal(card('/home/user/other.txt').current, undefined, 'the card of another file shows this download');
});

const states = [
  ['on its way', { progress: 0.4 }],
  ['finished', { progress: 1, done: true }],
  ['failed', { progress: 0, error: true }],
];
for (const [what, download] of states) {
  finding('F-121', `a download that is ${what} on the computer the user left does not show on the card of another computer`, async () => {
    await auth().selectComputer(ID['dev-1']);
    const left = { ...download, computer: selected() };
    put(left);
    const view = card();
    await shows(view, left);
    await auth().selectComputer(ID['dev-2']);
    await shows(view, undefined);
    assert.equal(card().current, undefined, 'a card that comes onto the screen now shows the other computer\'s download');
    // The second computer's own download of the path shows as usual...
    const own = { progress: 0.1, computer: selected() };
    assert.equal(own.computer, ID['dev-2']);
    put(own);
    await shows(view, own);
    // ...and not on the first computer, once the user is back there.
    await auth().selectComputer(ID['dev-1']);
    await shows(view, undefined);
  });

  finding('F-121', `a download that is ${what} on a computer of the account does not show on the card of a computer on the local network, nor the other way round`, async () => {
    await auth().selectComputer(ID['dev-1']);
    const left = { ...download, computer: selected() };
    put(left);
    const view = card();
    await shows(view, left);
    await pairLan();
    assert.equal(selected(), LAN.id);
    await shows(view, undefined);
    const own = { ...download, computer: selected() };
    put(own);
    await shows(view, own);
    await auth().selectComputer(ID['dev-1']);
    await shows(view, undefined);
    // Back on the local network, what was put there shows again.
    await auth().selectComputer(LAN.id);
    await shows(view, own);
  });
}

finding('F-121', 'no card shows a download when no computer is selected', async () => {
  await pairLan();
  const left = { progress: 0.4, computer: selected() };
  put(left);
  const view = card();
  await shows(view, left);
  await auth().disconnect();
  await shows(view, undefined);
  assert.equal(card().current, undefined);
});
