// F-102, F-103, F-106, F-109, F-115, F-118, F-119, F-120: which computer the app says it is using.
// (Findings 2, 3, 6 and 9 of the review of stage M1, and 15, 18, 19 and 20 of its second review.) `stores/authStore.ts` decides which
// computer is the current one. It has to agree with `services/cloud.ts` about which
// computers can be used at all, and it must not act on answers meant for another account.
// The account calls a computer by the id of its registration ('dev-1'). The app knows it by the id
// of its key, and lists it among its computers once its code was scanned; what the account lists
// besides is shown apart (`otherBindings`) and no key is kept for it.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { finding, restart, b64, random, settled, sleep, until, gate } from './support/harness.mjs';
import { startCloud, computer } from './support/fake-cloud.mjs';
import { publicKey } from './support/noise-ref.mjs';
import { directComputer, directPairing, stableId } from './support/bindings.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';

// Two accounts. Each has its own list of computers on the server, and every sign-in gets
// a token of its own.
const A = { account_id: 'acc-a', email: 'a@example.test' };
const B = { account_id: 'acc-b', email: 'b@example.test' };
const sessions = new Map(); // token -> email
const keys = { 'dev-1': random(32), 'dev-2': random(32), 'dev-9': random(32) };
const pcs = Object.fromEntries(Object.entries(keys).map(([id, key]) => [id, computer(key)]));
const device = (id, key = keys[id]) => ({ id, name: `PC ${id}`, online: true, pc_public_key: b64(publicKey(key)) });
const PAIRINGS = { 'pair-1': 'dev-1', 'pair-2': 'dev-2', 'pair-9': 'dev-9' };
// `lists` is what the server lists for each account (by email). `status`, when set for an
// account, is the HTTP status its list requests get instead. `hold`, when set, keeps the
// answer to the next list request of that account back until the gate opens. `holds`
// does the same for other requests, one request each.
const world = { lists: {}, status: {}, hold: null, holds: [] };
const server = await startCloud({
  api: async ({ method, path, auth, body }) => {
    const waiting = world.holds.find((hold) => !hold.reached && hold.method === method && hold.path === path);
    if (waiting) {
      waiting.reached = true;
      await waiting.gate.passed;
      if (waiting.answer) return waiting.answer;
    }
    if (path === '/v1/sessions' && method === 'POST') {
      const account = JSON.parse(body).email === B.email ? B : A;
      const token = `token-${sessions.size + 1}`;
      sessions.set(token, account.email);
      return { json: { ...account, token } };
    }
    const claim = /^\/v1\/pairings\/([^/]+)\/claim$/.exec(path);
    if (claim) return { json: device(PAIRINGS[claim[1]]) };
    if (path === '/v1/devices' && method === 'GET') {
      const email = sessions.get(auth.replace('Bearer ', ''));
      const hold = world.hold;
      if (hold && hold.email === email) {
        world.hold = null;
        hold.reached = true;
        await hold.gate.passed;
        if (hold.answer) return hold.answer;
      }
      if (world.status[email]) return { status: world.status[email], json: { error: 'refused' } };
      return { json: { devices: world.lists[email] ?? [] } };
    }
    return { json: {} };
  },
  relay: (socket, req) => {
    const id = new URL(req.url, 'http://relay').searchParams.get('device');
    if (!pcs[id]) return socket.close(4404, 'device_offline');
    pcs[id].accept(socket, req);
  },
});
/** Holds the next list request of `account` back; `release(answer?)` lets it go, with `answer` instead of the list. */
function holdList(account) {
  const hold = { email: account.email, gate: gate(), reached: false, answer: null };
  world.hold = hold;
  return { get reached() { return hold.reached; }, release(answer = null) { hold.answer = answer; hold.gate.open(); } };
}
/** Holds the next `method` request for `path` back until `release(answer?)`. A second hold takes the request after that. */
function holdNext(method, path) {
  const hold = { method, path, gate: gate(), reached: false, answer: null };
  world.holds.push(hold);
  return { get reached() { return hold.reached; }, release(answer = null) { hold.answer = answer; hold.gate.open(); } };
}

// A computer on the local network, paired directly, without the account.
const LAN = await directComputer(() => ({ status: 200, body: JSON.stringify({ hostname: 'lan-pc', model: 'm', provider: 'p', version: '1' }) }));
/** The id the app has for each computer: that of its key. */
const ID = Object.fromEntries(Object.entries(keys).map(([id, key]) => [id, stableId(key)]));
/** What the tests call the computer with this id. */
const nameOf = (id) => Object.keys(ID).find((name) => ID[name] === id) ?? id;

// The app. Every test starts it anew; `relaunch()` ends it and starts it again with what
// the keychain holds.
let app = null;
async function launch() {
  app?.cloud.closeRelay();
  const load = restart();
  app = {
    store: (await load('stores/authStore.ts')).useAuthStore,
    cloud: await load('services/cloud.ts'),
    api: await load('services/api.ts'),
    pairDirect: await directPairing(load),
  };
  await app.store.getState().restoreToken();
}
const relaunch = launch;
const auth = () => app.store.getState();
/** Waits for what the app started on its own (the refresh after a launch, the computer's details). */
const idle = async () => {
  for (let quiet = 0, seen = -1; quiet < 8;) {
    await sleep(10);
    if (server.log.length === seen) quiet += 1;
    else [quiet, seen] = [0, server.log.length];
  }
};
after(() => {
  app?.cloud.closeRelay();
  server.close();
  LAN.close();
});

const qr = (id) => `yuos://bind?p=${Object.keys(PAIRINGS).find((p) => PAIRINGS[p] === id)}&k=${b64(publicKey(keys[id]))}&t=${b64(random(32))}`;
/** Scans a computer's code and opens it, as the computers page does. */
async function use(id) {
  await auth().addComputer(qr(id));
  await auth().selectComputer(ID[id]);
}
/** Scans the code the computer on the local network shows and opens it. */
async function pairLan() {
  assert.equal(await app.pairDirect(LAN), LAN.id);
  await auth().selectComputer(LAN.id);
}
const listed = (id) => auth().computers.find((c) => c.id === ID[id]);
function assertCurrent(id) {
  assert.equal(auth().computer?.id, ID[id]);
  assert.equal(auth().isAuthenticated, true);
  assert.equal(app.api.getCloudComputer(), ID[id], 'requests do not go to the current computer');
}
/** The computer on the local network is the current one. */
function assertOnLan() {
  assert.equal(auth().computer?.id, LAN.id);
  assert.equal(auth().isAuthenticated, true);
  assert.equal(app.api.getCloudComputer(), LAN.id, 'requests do not go to the current computer');
}
function assertNoCurrent(why) {
  assert.equal(auth().isAuthenticated, false, why);
  assert.equal(auth().computer, null, why);
  assert.equal(app.api.getCloudComputer(), null, 'requests still go to the computer the app has left');
}

/** A phone on which A has just signed in. */
async function fresh() {
  keychain.reset();
  keychain.failing.writes = 0;
  keychain.latency.ms = 0;
  server.handlers.upgrade = undefined;
  for (const hold of world.holds) hold.gate.open();
  Object.assign(world, { lists: { [A.email]: [device('dev-1'), device('dev-2')], [B.email]: [device('dev-9')] }, status: {}, hold: null, holds: [] });
  await launch();
  await auth().signIn(A.email, 'pw');
  await idle();
}
beforeEach(fresh);

// ── After a restart ──────────────────────────────────────────────────────────

test('the computer the user was using is the current one after a restart', async () => {
  await use('dev-1');
  await relaunch();
  assertCurrent('dev-1');
  assert.equal(auth().isLoading, false);
  await idle();
  assertCurrent('dev-1');
});

finding('F-102', 'a computer whose key changed is not the current one after a restart', async () => {
  await use('dev-1');
  // The change is found while the app is doing something else, and the app is closed.
  world.lists[A.email] = [device('dev-1', random(32)), device('dev-2')];
  await app.cloud.refreshComputers(auth().account);
  world.status[A.email] = 500; // the list cannot be fetched during the next launch
  await relaunch();
  assertNoCurrent('a computer that cannot be connected to was made the current one');
  assert.equal(auth().isLoading, false);
  assert.equal(auth().account?.email, A.email, 'the user is no longer signed in');
  assert.equal(listed('dev-1')?.keyChanged, true);
  await idle();
  assertNoCurrent('a computer that cannot be connected to was made the current one');
});

finding('F-102', 'a computer that has to be scanned again is not the current one after a restart', async () => {
  await use('dev-1');
  // The computer leaves the account and comes back: the phone no longer holds a key for it.
  world.lists[A.email] = [device('dev-2')];
  await app.cloud.refreshComputers(auth().account);
  world.lists[A.email] = [device('dev-1'), device('dev-2')];
  await app.cloud.refreshComputers(auth().account);
  world.status[A.email] = 500;
  await relaunch();
  assert.equal(listed('dev-1'), undefined, 'the phone still has the computer whose key it no longer holds');
  assertNoCurrent('a computer that was never scanned was made the current one');
  await idle();
  assertNoCurrent('a computer that was never scanned was made the current one');
});

// ── While the app runs ───────────────────────────────────────────────────────

finding('F-102', 'when the key of the current computer changes, the app leaves that computer', async () => {
  await use('dev-1');
  world.lists[A.email] = [device('dev-1', random(32)), device('dev-2')];
  await auth().refreshComputers();
  assert.equal(listed('dev-1')?.keyChanged, true);
  assertNoCurrent('the app still says it is using a computer it cannot connect to');
  assert.equal(auth().account?.email, A.email, 'the user is no longer signed in');
});

finding('F-102', 'when the current computer is no longer on the account, the app leaves it', async () => {
  await use('dev-1');
  world.lists[A.email] = [device('dev-2')];
  await auth().refreshComputers();
  assert.equal(listed('dev-1'), undefined);
  assertNoCurrent('the app still says it is using a computer that is gone');
});

finding('F-102', 'the same when the launch finds the change', async () => {
  await use('dev-1');
  world.lists[A.email] = [device('dev-1', random(32)), device('dev-2')];
  await relaunch();
  await idle();
  await until(() => listed('dev-1')?.keyChanged === true);
  assertNoCurrent('the app still says it is using a computer it cannot connect to');
});

test('a change to another computer leaves the current one alone', async () => {
  await use('dev-2');
  await use('dev-1');
  world.lists[A.email] = [device('dev-1'), device('dev-2', random(32))];
  await auth().refreshComputers();
  assert.equal(listed('dev-2')?.keyChanged, true);
  assertCurrent('dev-1');
});

test('a computer on the local network stays the current one whatever happens to the account\'s computers', async () => {
  await use('dev-1');
  await pairLan();
  world.lists[A.email] = [device('dev-1', random(32))];
  await auth().refreshComputers();
  assertOnLan();
});

test('a computer that can be used again after a new scan becomes the current one', async () => {
  await use('dev-1');
  world.lists[A.email] = [device('dev-1', random(32)), device('dev-2')];
  await auth().refreshComputers().catch(() => {});
  world.lists[A.email] = [device('dev-1'), device('dev-2')];
  await use('dev-1');
  assertCurrent('dev-1');
  await auth().refreshComputers();
  assertCurrent('dev-1');
});

// The key change is found while the computer is being opened: the list request was under
// way when the user tapped the computer. Whichever of the two finishes first, the app must
// not end up using a computer it has learned it cannot trust. The keychain is slow here, as
// on a phone, so that the two overlap; the tap comes at different moments before and after
// the list is sent.
finding('F-102', 'a key change found while the computer is being opened does not leave it the current one', async () => {
  for (let delay = -60; delay <= 60; delay += 4) {
    await fresh();
    // The computer was in use before and is still connected; the user is on the computers page.
    await use('dev-1');
    await auth().disconnect();
    keychain.latency.ms = 15;
    const held = holdList(A);
    const refresh = auth().refreshComputers();
    refresh.catch(() => {});
    await until(() => held.reached);
    world.lists[A.email] = [device('dev-1', random(32)), device('dev-2')];
    let tap;
    if (delay < 0) {
      tap = auth().selectComputer(ID['dev-1']);
      tap.catch(() => {});
      await sleep(-delay);
      held.release();
    } else {
      held.release();
      await sleep(delay);
      tap = auth().selectComputer(ID['dev-1']);
    }
    await settled(tap, 3000);
    await settled(refresh, 3000);
    keychain.latency.ms = 0;
    await idle();
    assert.equal(listed('dev-1')?.keyChanged, true);
    assertNoCurrent(`tapped ${delay} ms after the list was sent: the app uses a computer whose key changed`);
  }
});

test('signing out leaves a computer on the local network the current one', async () => {
  await use('dev-1');
  await pairLan();
  await auth().signOut();
  assert.equal(auth().account, null);
  assertOnLan();
});

finding('F-102', 'a computer opened while the account is signing out is not left the current one', async () => {
  await use('dev-1');
  await use('dev-2');
  // Signing out tells the server first, and that can take a while. The computers page is
  // on screen meanwhile.
  const held = holdNext('DELETE', '/v1/phones/me');
  const out = auth().signOut();
  await until(() => held.reached);
  await settled(auth().selectComputer(ID['dev-1']), 3000);
  held.release();
  await out;
  await idle();
  assert.equal(auth().account, null);
  assert.deepEqual(auth().computers, []);
  assertNoCurrent('nobody is signed in, yet a computer of the account is the current one');
  await relaunch();
  await idle();
  assertNoCurrent('nobody is signed in, yet a computer of the account is the current one after a restart');
});

// ── When the list cannot be fetched or written down ──────────────────────────

finding('F-109', 'a key change that could not be written down still shows, and the app leaves that computer', async () => {
  await use('dev-1');
  world.lists[A.email] = [device('dev-1', random(32)), device('dev-2')];
  keychain.failing.writes = Infinity;
  const [outcome] = await settled(auth().refreshComputers(), 3000);
  keychain.failing.writes = 0;
  assert.equal(outcome, 'rejected', 'the caller is not told that the list could not be saved');
  assert.equal(listed('dev-1')?.keyChanged, true, 'the list on screen does not show the key change');
  assertNoCurrent('the app still says it is using a computer it cannot connect to');
});

test('a list that cannot be fetched leaves everything as it was, and the caller is told', async () => {
  await use('dev-1');
  const before = auth().computers;
  world.status[A.email] = 500;
  const [outcome] = await settled(auth().refreshComputers(), 3000);
  assert.equal(outcome, 'rejected');
  assert.deepEqual(auth().computers, before);
  assertCurrent('dev-1');
});

// ── Answers for an account that is gone ──────────────────────────────────────

test('a 401 for the account that is signed in signs it out', async () => {
  await use('dev-1');
  world.status[A.email] = 401;
  assert.equal((await settled(auth().refreshComputers(), 3000))[0], 'resolved');
  assert.equal(auth().account, null);
  assert.equal(await app.cloud.getAccount(), null);
  assertNoCurrent('a signed-out account still has a current computer');
});

/** A's list request is under way; A signs out and B signs in. Returns the request and how to answer it. */
async function listOutlivesAccount() {
  const held = holdList(A);
  const request = auth().refreshComputers();
  request.catch(() => {});
  await until(() => held.reached);
  await auth().signOut();
  await auth().signIn(B.email, 'pw');
  await use('dev-9');
  return { held, request };
}
async function assertSignedInAsB() {
  assert.equal(auth().account?.email, B.email, 'the account that is signed in was signed out');
  assert.equal((await app.cloud.getAccount())?.email, B.email, 'the account that is signed in was removed from the keychain');
  assert.deepEqual(ids(auth().computers), ['dev-9']);
  assertCurrent('dev-9');
}

finding('F-106', 'a 401 for an account that has signed out does not sign the next account out', async () => {
  const { held, request } = await listOutlivesAccount();
  held.release({ status: 401, json: { error: 'The session has ended.' } });
  assert.equal((await settled(request, 3000))[0], 'resolved', 'an answer for an account that is gone was reported as a failure');
  await idle();
  await assertSignedInAsB();
});

finding('F-106', 'a 401 for an earlier session of the same account does not sign the new session out', async () => {
  await use('dev-1');
  const held = holdList(A);
  const request = auth().refreshComputers();
  request.catch(() => {});
  await until(() => held.reached);
  await auth().signOut();
  await auth().signIn(A.email, 'pw');
  await use('dev-1');
  const token = auth().account.token;
  held.release({ status: 401, json: { error: 'The session has ended.' } });
  assert.equal((await settled(request, 3000))[0], 'resolved', 'an answer for a session that is gone was reported as a failure');
  await idle();
  assert.equal(auth().account?.token, token, 'the session that is signed in was signed out');
  assert.equal((await app.cloud.getAccount())?.token, token);
  assertCurrent('dev-1');
});

finding('F-106', 'a list for an account that has signed out is dropped without a word', async () => {
  const { held, request } = await listOutlivesAccount();
  held.release();
  assert.equal((await settled(request, 3000))[0], 'resolved', 'an answer for an account that is gone was reported as a failure');
  await assertSignedInAsB();
});

finding('F-106', 'a failure for an account that has signed out is dropped without a word', async () => {
  const { held, request } = await listOutlivesAccount();
  held.release({ status: 500, json: { error: 'The server is busy.' } });
  assert.equal((await settled(request, 3000))[0], 'resolved', 'an answer for an account that is gone was reported as a failure');
  await assertSignedInAsB();
});

// The server ends the session as part of signing out, so a list request still under way
// is answered 401 while the app is still signing out. That must not start a second
// signing-out that finishes after someone else has signed in.
finding('F-106', 'a 401 that comes while the account is signing out does not sign the next account out', async () => {
  await use('dev-1');
  const list = holdList(A);
  const request = auth().refreshComputers();
  request.catch(() => {});
  await until(() => list.reached);
  const first = holdNext('DELETE', '/v1/phones/me');
  const second = holdNext('DELETE', '/v1/phones/me');
  const out = auth().signOut();
  await until(() => first.reached);
  list.release({ status: 401, json: { error: 'The session has ended.' } });
  await sleep(100); // the app has dealt with the 401
  first.release();
  await out;
  await auth().signIn(B.email, 'pw');
  await use('dev-9');
  second.release();
  assert.equal((await settled(request, 3000))[0], 'resolved');
  await idle();
  await assertSignedInAsB();
});

finding('F-106', 'signing out twice at once signs out once, and both calls end when it is done', async () => {
  await use('dev-1');
  const held = holdNext('DELETE', '/v1/phones/me');
  const one = auth().signOut();
  await until(() => held.reached);
  const two = auth().signOut();
  assert.equal((await settled(two, 100))[0], 'pending', 'the second call ended before the account was signed out');
  held.release();
  await Promise.all([one, two]);
  assert.equal(auth().account, null);
  assert.equal(await app.cloud.getAccount(), null);
  assertNoCurrent('a signed-out account still has a current computer');
});

test('signing out can be tried again after it failed', async () => {
  await use('dev-1');
  keychain.failing.deletes = Infinity;
  assert.equal((await settled(auth().signOut(), 3000))[0], 'rejected');
  keychain.failing.deletes = 0;
  assert.equal((await settled(auth().signOut(), 3000))[0], 'resolved');
  assert.equal(auth().account, null);
  assert.equal(await app.cloud.getAccount(), null);
  assertNoCurrent('a signed-out account still has a current computer');
});

// ── Deleting the account ─────────────────────────────────────────────────────

test('deleting the account signs it out and leaves its computer', async () => {
  await use('dev-1');
  assert.equal((await settled(auth().deleteAccount(), 3000))[0], 'resolved');
  assert.equal(auth().account, null);
  assert.deepEqual(auth().computers, []);
  assert.equal(await app.cloud.getAccount(), null);
  assert.deepEqual(await app.cloud.getComputers(), []);
  assertNoCurrent('a deleted account still has a current computer');
  await relaunch();
  assertNoCurrent('a deleted account has a current computer again after a restart');
});

test('a deletion the server refuses leaves the account signed in, and the caller is told', async () => {
  await use('dev-1');
  const held = holdNext('DELETE', '/v1/accounts/me');
  const deletion = auth().deleteAccount();
  deletion.catch(() => {});
  await until(() => held.reached);
  held.release({ status: 500, json: { error: 'The server is busy.' } });
  assert.equal((await settled(deletion, 3000))[0], 'rejected');
  assert.equal(auth().account?.email, A.email);
  assert.equal((await app.cloud.getAccount())?.email, A.email);
  assertCurrent('dev-1');
});

/**
 * The request that deletes A's account is under way; A is signed out (`leave`) and B
 * signs in. Returns the deletion and how to answer it.
 */
async function deletionOutlivesAccount(leave = () => auth().signOut()) {
  await use('dev-1');
  const held = holdNext('DELETE', '/v1/accounts/me');
  const deletion = auth().deleteAccount();
  deletion.catch(() => {});
  await until(() => held.reached);
  await leave();
  assert.equal(auth().account, null);
  await auth().signIn(B.email, 'pw');
  await use('dev-9');
  return { held, deletion };
}

finding('F-106', 'an account deletion that ends after the next account signed in leaves that account alone', async () => {
  const { held, deletion } = await deletionOutlivesAccount();
  held.release();
  assert.equal((await settled(deletion, 3000))[0], 'resolved');
  await idle();
  await assertSignedInAsB();
  await relaunch();
  await idle();
  await assertSignedInAsB();
});

// The server has already ended the session, so a list request answers 401 and signs A out.
finding('F-106', 'the same when a 401 signed the account out before the deletion ended', async () => {
  const { held, deletion } = await deletionOutlivesAccount(async () => {
    world.status[A.email] = 401;
    await auth().refreshComputers();
  });
  held.release();
  assert.equal((await settled(deletion, 3000))[0], 'resolved');
  await idle();
  await assertSignedInAsB();
});

finding('F-106', 'a deletion the server refuses after the account signed out is dropped without a word', async () => {
  const { held, deletion } = await deletionOutlivesAccount();
  held.release({ status: 401, json: { error: 'The session has ended.' } });
  assert.equal((await settled(deletion, 3000))[0], 'resolved', 'an answer for an account that is gone was reported as a failure');
  await idle();
  await assertSignedInAsB();
});

// The other way round: the account is being signed out, its deletion ends first, and the
// sign-out ends after someone else has signed in.
/** A's sign-out is under way (`begin` starts it); A's deletion ends, and `next` signs in. Returns how to let the sign-out go on, and the sign-out. */
async function signOutOutlivesDeletion(begin, next = B) {
  await use('dev-1');
  const held = holdNext('DELETE', '/v1/phones/me');
  const out = begin();
  out.catch(() => {});
  await until(() => held.reached);
  assert.equal((await settled(auth().deleteAccount(), 3000))[0], 'resolved');
  assert.equal(auth().account, null);
  delete world.status[A.email];
  await auth().signIn(next.email, 'pw');
  await use(next === B ? 'dev-9' : 'dev-1');
  return { held, out };
}

finding('F-106', 'a sign-out that ends after the account was deleted and the next one signed in leaves that account alone', async () => {
  const { held, out } = await signOutOutlivesDeletion(() => auth().signOut());
  held.release();
  assert.equal((await settled(out, 3000))[0], 'resolved');
  await idle();
  await assertSignedInAsB();
  await relaunch();
  await idle();
  await assertSignedInAsB();
});

finding('F-106', 'the same when a 401 started the sign-out', async () => {
  const { held, out } = await signOutOutlivesDeletion(() => {
    world.status[A.email] = 401;
    return auth().refreshComputers();
  });
  held.release();
  assert.equal((await settled(out, 3000))[0], 'resolved');
  await idle();
  await assertSignedInAsB();
});

finding('F-106', 'the same when the same person signs in again', async () => {
  const { held, out } = await signOutOutlivesDeletion(() => auth().signOut(), A);
  const token = auth().account.token;
  held.release();
  assert.equal((await settled(out, 3000))[0], 'resolved');
  await idle();
  assert.equal(auth().account?.token, token, 'the session that is signed in was signed out');
  assert.equal((await app.cloud.getAccount())?.token, token, 'the session that is signed in was removed from the keychain');
  assertCurrent('dev-1');
});

test('a deletion that ends after signing out, with nobody signed in, changes nothing', async () => {
  await use('dev-1');
  const held = holdNext('DELETE', '/v1/accounts/me');
  const deletion = auth().deleteAccount();
  deletion.catch(() => {});
  await until(() => held.reached);
  await auth().signOut();
  held.release();
  assert.equal((await settled(deletion, 3000))[0], 'resolved');
  assert.equal(auth().account, null);
  assert.deepEqual(auth().computers, []);
  assert.equal(await app.cloud.getAccount(), null);
  assertNoCurrent('nobody is signed in');
});

test('an answer that comes after signing out, with nobody signed in, changes nothing', async () => {
  await use('dev-1');
  const held = holdList(A);
  const request = auth().refreshComputers();
  request.catch(() => {});
  await until(() => held.reached);
  await auth().signOut();
  held.release({ status: 401, json: { error: 'The session has ended.' } });
  assert.equal((await settled(request, 3000))[0], 'resolved');
  assert.equal(auth().account, null);
  assert.deepEqual(auth().computers, []);
});

// ── Telling the pages that the computer was opened again ─────────────────────

finding('F-103', '`activation` goes up every time a computer is made the current one, also the same one again', async () => {
  const count = () => auth().activation;
  assert.equal(typeof count(), 'number');
  let last = count();
  const wentUp = (what) => {
    assert.ok(count() > last, `activation did not go up when ${what}`);
    last = count();
  };
  await use('dev-1');
  wentUp('a computer was opened');
  await auth().selectComputer(ID['dev-1']);
  wentUp('the same computer was opened again');
  await use('dev-1');
  wentUp('the same computer was scanned and opened again');
  await use('dev-2');
  wentUp('another computer was opened');
  await pairLan();
  wentUp('a computer on the local network was paired');
  await auth().selectComputer(ID['dev-1']);
  wentUp('a cloud computer was opened');
  await auth().selectComputer(LAN.id);
  wentUp('the computer on the local network was opened');
  // Nothing was opened:
  await auth().refreshComputers();
  assert.equal(count(), last, 'activation went up on a refresh');
  await relaunch();
  assertOnLan();
  assert.ok(count() > 0, 'activation did not go up when the launch opened the computer');
});

// ── F-115: the last moments of a sign-out ────────────────────────────────────
// The account and its list are gone from the keychain a moment before the app shows the
// sign-in page. What is asked for with the account in that moment belongs to nobody.

/** The names of these computers or registrations. */
function ids(computers) { return computers.map((c) => nameOf(c.id)); }
const storedIds = async () => ids(await app.cloud.getComputers());
/** What the keychain holds of the lists of computers, in whichever of its stores. */
const storedLists = () => keychain.all().filter((item) => item.key === 'computers').flatMap((item) => JSON.parse(item.value));
/** Starts signing A out on a slow keychain and returns once the account and its list are gone from it. */
async function signingOutNearlyDone() {
  keychain.latency.ms = 60;
  const out = auth().signOut();
  out.catch(() => {});
  await until(() => !keychain.find('account') && storedLists().length === 0);
  // (Wrapped: an async function that returns a promise waits for it.)
  return { out };
}
/** B has scanned its computer. Nothing the account that signed out lists is B's, scanned or not. */
async function assertSignedInAsBWithItsList() {
  assert.equal(auth().account?.email, B.email);
  assert.deepEqual(ids(auth().computers), ['dev-9']);
  assert.deepEqual(ids(auth().otherBindings), [], 'the list of the account that signed out is shown to the next one');
  assert.deepEqual(await storedIds(), ['dev-9'], 'the list of the account that signed out was written over the list of the next one');
}

finding('F-115', 'a list the app asks for in the last moments of a sign-out is not written into the next account\'s list', async () => {
  await use('dev-1');
  const { out } = await signingOutNearlyDone();
  const held = holdList(A);
  const late = auth().refreshComputers();
  late.catch(() => {});
  await out;
  keychain.latency.ms = 0;
  await auth().signIn(B.email, 'pw');
  await use('dev-9');
  await idle();
  world.hold = null;
  held.release();
  await settled(late, 3000);
  await idle();
  await assertSignedInAsBWithItsList();
});

finding('F-115', 'the same when the list is asked for with the account that is being signed out', async () => {
  await use('dev-1');
  const a = auth().account;
  const { out } = await signingOutNearlyDone();
  const held = holdList(A);
  const late = app.cloud.refreshComputers(a);
  // Either the request goes out, and its answer is kept back, or it is refused at once.
  await Promise.race([until(() => held.reached).catch(() => {}), late.catch(() => {})]);
  await out;
  keychain.latency.ms = 0;
  world.hold = null;
  await auth().signIn(B.email, 'pw');
  await use('dev-9');
  await idle();
  held.release();
  assert.equal((await settled(late, 3000))[0], 'rejected', 'the list of an account that had signed out was taken');
  await idle();
  await assertSignedInAsBWithItsList();
});

finding('F-115', 'an account that has signed out cannot change the next account\'s list, whenever it is used', async () => {
  await use('dev-1');
  const a = auth().account;
  await auth().signOut();
  await auth().signIn(B.email, 'pw');
  await use('dev-9');
  await idle();
  assert.equal((await settled(app.cloud.refreshComputers(a), 3000))[0], 'rejected', 'a list was taken for an account that has signed out');
  await assertSignedInAsBWithItsList();
  assert.equal((await settled(app.cloud.claimComputer(a, qr('dev-2')), 3000))[0], 'rejected', 'a computer was added for an account that has signed out');
  await assertSignedInAsBWithItsList();
  assert.equal((await settled(app.cloud.removeComputer(a, ID['dev-9']), 3000))[0], 'rejected', 'a computer was removed for an account that has signed out');
  await assertSignedInAsBWithItsList();
});

// ── F-120: a keychain that refuses in the middle of a sign-out ───────────────
// Once the account is gone from the keychain the phone is signed out, and the app has to
// say so, whatever else could not be tidied up.

function assertSignedOut() {
  assert.equal(auth().account, null, 'the app still shows the account as signed in');
  assert.deepEqual(auth().computers, []);
  assertNoCurrent('nobody is signed in, yet a computer of the account is the current one');
}
for (const [name, leave] of [['signing out', () => auth().signOut()], ['deleting the account', () => auth().deleteAccount()]]) {
  finding('F-120', `${name}: the account is signed out even when its list of computers could not be deleted`, async () => {
    await use('dev-1');
    keychain.failing.keys.add('computers');
    assert.equal((await settled(leave(), 3000))[0], 'resolved', 'the caller was told it failed, and the account is gone from the keychain');
    assert.equal(await app.cloud.getAccount(), null);
    assertSignedOut();
    await relaunch();
    await idle();
    assertSignedOut();
  });

  finding('F-120', `${name}: the account is signed out even when the note of the last computer could not be cleared`, async () => {
    await use('dev-1');
    await auth().disconnect();
    keychain.failing.keys.add('yu_selected_computer');
    assert.equal((await settled(leave(), 3000))[0], 'resolved', 'the caller was told it failed, and the account is gone from the keychain');
    assert.equal(await app.cloud.getAccount(), null);
    assertSignedOut();
  });
}

finding('F-120', 'the app shows the user as signed out as soon as the account is gone from the keychain, before the rest is tidied up', async () => {
  await use('dev-1');
  // On a slow keychain the tidying up takes a while; nobody is signed in during it.
  const { out } = await signingOutNearlyDone();
  assertSignedOut();
  assert.equal((await settled(out, 3000))[0], 'resolved');
  assertSignedOut();
});

finding('F-120', 'a list that could not be deleted is not passed on to whoever signs in next', async () => {
  await use('dev-1');
  keychain.failing.keys.add('computers');
  await settled(auth().signOut(), 3000);
  // As long as the old list cannot be removed, nobody is signed in on top of it.
  assert.equal((await settled(auth().signIn(B.email, 'pw'), 3000))[0], 'rejected', 'an account was signed in on top of the list of the one before');
  assert.equal(auth().account, null);
  assert.equal(await app.cloud.getAccount(), null);
  keychain.failing.keys.clear();
  // The same person signs in again: the computers are listed, and have to be scanned again.
  await auth().signIn(A.email, 'pw');
  await idle();
  assert.deepEqual(ids(auth().otherBindings).sort(), ['dev-1', 'dev-2']);
  assert.equal(listed('dev-1'), undefined, 'the key from before the sign-out is still trusted');
  assert.equal(JSON.stringify(await app.cloud.getComputers()).includes(b64(publicKey(keys['dev-1']))), false);
});

finding('F-120', 'answers for an account stop counting once it is gone from the keychain, even when its list could not be deleted', async () => {
  await use('dev-1');
  const held = holdList(A);
  const late = auth().refreshComputers();
  late.catch(() => {});
  await until(() => held.reached);
  keychain.failing.keys.add('computers');
  await settled(auth().signOut(), 3000);
  keychain.failing.keys.clear();
  await auth().signIn(B.email, 'pw');
  await use('dev-9');
  await idle();
  held.release();
  await settled(late, 3000);
  await idle();
  await assertSignedInAsBWithItsList();
});

test('an account that cannot be removed from the keychain stays signed in, and signing out can be tried again', async () => {
  await use('dev-1');
  await auth().disconnect();
  keychain.failing.keys.add('account');
  assert.equal((await settled(auth().signOut(), 3000))[0], 'rejected');
  assert.equal(auth().account?.email, A.email);
  assert.equal((await app.cloud.getAccount())?.email, A.email);
  assert.deepEqual(ids([...auth().computers, ...auth().otherBindings]).sort(), ['dev-1', 'dev-2']);
  assert.equal((await app.cloud.getComputers()).find((c) => c.id === ID['dev-1'])?.scanned, true);
  keychain.failing.keys.clear();
  assert.equal((await settled(auth().signOut(), 3000))[0], 'resolved');
  assert.equal(await app.cloud.getAccount(), null);
  assertSignedOut();
});

// ── F-118: two choices at once ───────────────────────────────────────────────
// Opening a computer takes as long as the connection takes. What the user chose last is
// what counts, however late the earlier choice comes through.

/** Starts opening dev-2 over a connection that does not come through until `open()`. */
async function openingSlowly() {
  app.cloud.closeRelay();
  const slow = gate();
  server.handlers.upgrade = (req) => (req.url.includes('device=dev-2') ? slow.passed : undefined);
  const early = auth().selectComputer(ID['dev-2']);
  early.catch(() => {});
  await sleep(100);
  return { early, open: slow.open };
}
finding('F-118', 'the computer that was chosen last is the current one, however long the earlier choice took', async () => {
  await use('dev-2');
  await use('dev-1');
  const { early, open } = await openingSlowly();
  await auth().selectComputer(ID['dev-1']);
  assertCurrent('dev-1');
  open();
  assert.equal((await settled(early, 5000))[0], 'resolved', 'the earlier choice neither ended nor failed quietly');
  await idle();
  assertCurrent('dev-1');
  await relaunch();
  assertCurrent('dev-1');
});

finding('F-118', 'leaving the computers behind is not undone by a computer that was still being opened', async () => {
  await use('dev-2');
  await use('dev-1');
  const { early, open } = await openingSlowly();
  await auth().disconnect();
  open();
  assert.equal((await settled(early, 5000))[0], 'resolved', 'the earlier choice neither ended nor failed quietly');
  await idle();
  assertNoCurrent('the user left, and a computer that was still being opened became the current one');
  await relaunch();
  assertNoCurrent('the same after a restart');
});

finding('F-118', 'going back to the computer on the local network is not undone by a computer that was still being opened', async () => {
  await use('dev-2');
  await pairLan();
  await auth().selectComputer(ID['dev-2']);
  const { early, open } = await openingSlowly();
  await auth().selectComputer(LAN.id);
  open();
  assert.equal((await settled(early, 5000))[0], 'resolved', 'the earlier choice neither ended nor failed quietly');
  await idle();
  assertOnLan();
  await relaunch();
  assertOnLan();
});

// ── F-119: a computer that leaves the account while it is being opened ────────

finding('F-119', 'opening a computer that left the account in the meantime fails, and the caller is told', async () => {
  await use('dev-2');
  await use('dev-1');
  // The connection is there; the note of which computer is open is being written.
  const held = keychain.holdWrite('yu_selected_computer');
  const opening = auth().selectComputer(ID['dev-2']);
  opening.catch(() => {});
  await until(() => held.reached);
  world.lists[A.email] = [device('dev-1')];
  await auth().refreshComputers();
  held.release();
  const [outcome, error] = await settled(opening, 3000);
  assert.equal(outcome, 'rejected', 'opening it ended as if it had worked');
  assert.equal(error.code, 'phone_authorization_required');
  assertCurrent('dev-1');
});

test('opening a computer that leaves the account before the connection is there fails, and the caller is told', async () => {
  await use('dev-2');
  await use('dev-1');
  const { early, open } = await openingSlowly();
  world.lists[A.email] = [device('dev-1')];
  await auth().refreshComputers();
  open();
  const [outcome, error] = await settled(early, 5000);
  assert.equal(outcome, 'rejected');
  assert.equal(error.code, 'phone_authorization_required');
  assertCurrent('dev-1');
});
