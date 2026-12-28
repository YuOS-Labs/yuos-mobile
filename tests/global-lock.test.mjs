// F-6: the app lock belongs to the phone, not to the computer that is selected.
//
// What these tests expect of the code besides the functions it has today:
// - `loadSettings()` reads the lock's switch and timeout for the whole phone. The tests pass
//   `{ userId }`, as the app does today; the option may be ignored or go away. When the
//   keychain cannot be read it may resolve or reject.
// - When the settings could not be read the lock's status is 'locked', which is what shows the
//   lock screen and its button. The button (`requestBiometricUnlock()`) reads them again.
// - `ApprovalTaps` may be mounted whatever the lock's status is. It looks at `useLockStore`
//   itself, and keeps a tap until the status is 'unlocked'.
// - Settings that earlier versions kept per computer need not be carried over.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { finding, restart, b64, random, sleep, until } from './support/harness.mjs';
import { startCloud, computer, ACCOUNT } from './support/fake-cloud.mjs';
import { publicKey } from './support/noise-ref.mjs';
import { mount } from './support/hooks.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';
import { device as phone, prompts, reset as resetPhone } from './stubs/expo-local-authentication.mjs';
import { tap, clearLastNotificationResponse } from './stubs/expo-notifications.mjs';
import { pushed, replaced } from './stubs/expo-router.mjs';
import { alerts, appKilled } from './stubs/react-native.mjs';

const TEN_MINUTES = 10 * 60 * 1000;
const HALF_AN_HOUR = 30 * 60 * 1000;
const TASKS = '/(tabs)/today/tasks';

// Two computers of one account.
const keys = { 'dev-1': random(32), 'dev-2': random(32) };
const pcs = Object.fromEntries(Object.entries(keys).map(([id, key]) => [id, computer(key)]));
const PAIRINGS = { 'pair-1': 'dev-1', 'pair-2': 'dev-2' };
const listed = (id) => ({ id, name: `PC ${id}`, online: true, pc_public_key: b64(publicKey(keys[id])) });
const qr = (pairing) => `yuos://bind?p=${pairing}&k=${b64(publicKey(keys[PAIRINGS[pairing]]))}&t=${b64(random(32))}`;
let offline = [];
const server = await startCloud({
  api: ({ path }) => {
    if (path === '/v1/sessions') return { json: ACCOUNT };
    const claim = /^\/v1\/pairings\/([^/]+)\/claim$/.exec(path);
    if (claim) return { json: listed(PAIRINGS[claim[1]]) };
    if (path === '/v1/devices') return { json: { devices: Object.keys(keys).map(listed) } };
    return { json: {} };
  },
  relay: (socket, req) => {
    const id = new URL(req.url, 'http://relay').searchParams.get('device');
    if (!pcs[id] || offline.includes(id)) return socket.close(4404, 'device_offline');
    pcs[id].accept(socket, req);
  },
});

let app = null;
function kill() {
  app?.end();
  app = null;
  appKilled();
}
after(() => { kill(); server.close(); });

/**
 * Starts the app's process, with what the keychain holds, in the order of app/_layout.tsx: the
 * lock is mounted, the account and computer are restored, the settings are read, and they are
 * read again when another computer becomes the current one. `beforeSettings` runs just before
 * they are read for the first time.
 */
async function start({ beforeSettings } = {}) {
  kill();
  const load = restart();
  const cloud = await load('services/cloud.ts');
  const { useAuthStore } = await load('stores/authStore.ts');
  const { useSettingsStore } = await load('stores/settingsStore.ts');
  const { useLockStore } = await load('stores/lockStore.ts');
  const lock = await load('hooks/useBiometricLock.ts');
  const { ApprovalTaps } = await load('components/notifications/ApprovalTaps.tsx');
  const seen = [useLockStore.getState().status];
  const stops = [useLockStore.subscribe(({ status }) => { if (status !== seen.at(-1)) seen.push(status); })];
  const auth = () => useAuthStore.getState();
  const settings = () => useSettingsStore.getState();
  const reload = () => settings().loadSettings({ userId: auth().computer?.id ?? null }).catch(() => {});
  app = {
    auth,
    settings,
    reload,
    seen,   // the lock's states since the start, as they came
    status: () => useLockStore.getState().status,
    lockAgain: () => useLockStore.getState().setStatus('locked'),
    pressUnlock: lock.requestBiometricUnlock,
    end() {
      for (const stop of stops) stop();
      cloud.closeRelay();
    },
  };
  for (const hook of [lock.useBiometricLock, ApprovalTaps]) stops.push(mount(hook).unmount);
  await auth().restoreToken();
  await beforeSettings?.();
  await reload();
  stops.push(useAuthStore.subscribe((now, before) => {
    if (now.computer?.id !== before.computer?.id) void reload();
  }));
}

/** Long enough for the app to have done whatever it does without waiting for anything. */
const aMoment = () => sleep(150);
const becomes = (status, why) => until(() => app.status() === status).catch(() => assert.fail(`${why} (it is "${app.status()}")`));

/** The app is started on dev-1 with the lock on, and the person holding the phone dismisses the prompt. */
async function startLocked() {
  await app.settings().setBiometricEnabled(true);
  await app.settings().setBiometricLockTimeoutMs(TEN_MINUTES);
  phone.answer = 'user_cancel';
  await start();
  await becomes('locked', 'the app is not locked after the prompt was dismissed');
  assert.equal(app.auth().computer.id, 'dev-1');
}
/** The lock screen's button is pressed and the prompt passed. */
async function unlock() {
  phone.answer = 'success';
  await app.pressUnlock();
  await becomes('unlocked', 'the app did not open after the prompt was passed');
}

// The user has two computers, is using dev-1, and the lock is off.
beforeEach(async () => {
  kill();
  keychain.reset();
  resetPhone();
  clearLastNotificationResponse();
  offline = [];
  await start();
  await app.auth().signIn('user@example.test', 'pw');
  for (const pairing of ['pair-2', 'pair-1']) {
    await app.auth().addComputer(qr(pairing));
    await app.auth().selectComputer(PAIRINGS[pairing]);
  }
  await becomes('unlocked', 'the app did not open with the lock off');
  await aMoment();
  pushed.length = 0;
  replaced.length = 0;
  alerts.length = 0;
});

// ─── One switch and one timeout for the phone ───

finding('F-6', 'the lock and its timeout stay as they were set when another computer is chosen', async () => {
  await app.settings().setBiometricEnabled(true);
  await app.settings().setBiometricLockTimeoutMs(TEN_MINUTES);
  await app.auth().selectComputer('dev-2');
  await aMoment();
  assert.equal(app.auth().computer.id, 'dev-2');
  assert.equal(app.settings().biometricEnabled, true, 'the lock went off with the change of computer');
  assert.equal(app.settings().biometricLockTimeoutMs, TEN_MINUTES);
});

finding('F-6', 'a lock switched on at one computer asks when the app is started on another', async () => {
  await app.settings().setBiometricEnabled(true);
  await app.settings().setBiometricLockTimeoutMs(TEN_MINUTES);
  await app.auth().selectComputer('dev-2');
  await aMoment();
  prompts.length = 0;
  phone.answer = 'user_cancel';
  await start();
  await becomes('locked', 'the app is not locked');
  assert.equal(app.auth().computer.id, 'dev-2');
  assert.ok(prompts.length > 0, 'the app did not ask');
  assert.equal(app.settings().biometricLockTimeoutMs, TEN_MINUTES);
});

finding('F-6', 'what is changed at the second computer holds at the first, also after a restart', async () => {
  await app.settings().setBiometricEnabled(true);
  await app.settings().setBiometricLockTimeoutMs(TEN_MINUTES);
  await app.auth().selectComputer('dev-2');
  await aMoment();
  await app.settings().setBiometricLockTimeoutMs(HALF_AN_HOUR);
  await app.settings().setBiometricEnabled(false);
  await app.auth().selectComputer('dev-1');
  await aMoment();
  assert.equal(app.settings().biometricEnabled, false, 'the lock came back on with the change of computer');
  assert.equal(app.settings().biometricLockTimeoutMs, HALF_AN_HOUR);
  prompts.length = 0;
  await start();
  await becomes('unlocked', 'the app did not open with the lock off');
  assert.equal(prompts.length, 0);
  assert.equal(app.settings().biometricEnabled, false);
  assert.equal(app.settings().biometricLockTimeoutMs, HALF_AN_HOUR);
});

test('the lock and its timeout are kept over a restart on the same computer', async () => {
  await startLocked();
  assert.equal(app.settings().biometricEnabled, true);
  assert.equal(app.settings().biometricLockTimeoutMs, TEN_MINUTES);
  await unlock();
});

test('the other settings are left alone by the lock, a change of computer and a restart', async () => {
  await app.settings().setColorScheme('dark');
  app.settings().setSpeechLanguage('zh');
  await app.settings().setBiometricEnabled(true);
  await app.settings().setBiometricLockTimeoutMs(TEN_MINUTES);
  await app.auth().selectComputer('dev-2');
  await aMoment();
  await app.settings().setBiometricEnabled(false);
  assert.equal(app.settings().colorScheme, 'dark');
  assert.equal(app.settings().speechLanguage, 'zh');
  await start();
  assert.equal(app.settings().colorScheme, 'dark');
});

// ─── Only switching the lock off, or passing the prompt, opens a locked app ───

finding('F-6', 'a locked app stays locked when another computer becomes the current one', async () => {
  await startLocked();
  await app.auth().selectComputer('dev-2');
  await app.reload();
  await aMoment();
  assert.equal(app.auth().computer.id, 'dev-2');
  assert.ok(!app.seen.includes('unlocked'), `the app opened by itself: ${app.seen.join(' → ')}`);
  await becomes('locked', 'the app is not locked');
  await unlock();
});

test('a locked app stays locked when its settings are read again', async () => {
  await startLocked();
  await app.reload();
  await aMoment();
  assert.ok(!app.seen.includes('unlocked'), `the app opened by itself: ${app.seen.join(' → ')}`);
  await becomes('locked', 'the app is not locked');
});

test('switching the lock off opens a locked app', async () => {
  await startLocked();
  await app.settings().setBiometricEnabled(false);
  await becomes('unlocked', 'the app is still locked although the lock was switched off');
});

// ─── Settings that cannot be read ───

finding('F-6', 'a locked app stays locked when reading its settings again fails, and can be unlocked later', async () => {
  await startLocked();
  await aMoment();
  keychain.failing.reads = Infinity;
  await app.reload();
  await aMoment();
  assert.ok(!app.seen.includes('unlocked'), `the app opened by itself: ${app.seen.join(' → ')}`);
  await becomes('locked', 'the app is not locked');
  keychain.failing.reads = 0;
  await unlock();
  assert.equal(app.settings().biometricEnabled, true, 'the lock was lost with the failed read');
  assert.equal(app.settings().biometricLockTimeoutMs, TEN_MINUTES);
});

for (const on of [true, false]) {
  finding('F-6', `an app that cannot read its settings at the start is locked until they can be read (lock ${on ? 'on' : 'off'})`, async () => {
    await app.settings().setBiometricEnabled(on);
    await app.settings().setBiometricLockTimeoutMs(TEN_MINUTES);
    phone.answer = 'user_cancel';
    await start({
      beforeSettings: async () => {
        // The account and computer have been read; from here on the keychain refuses.
        await aMoment();
        keychain.failing.reads = Infinity;
      },
    });
    await aMoment();
    assert.ok(!app.seen.includes('unlocked'), `the app opened without knowing whether it is locked: ${app.seen.join(' → ')}`);
    await becomes('locked', 'the app does not show the lock screen');
    keychain.failing.reads = 0;
    await unlock();
    assert.equal(app.settings().biometricEnabled, on, 'the switch does not show what was stored');
    assert.equal(app.settings().biometricLockTimeoutMs, TEN_MINUTES);
  });
}

// ─── A tap on the notification of a waiting request ───

const waiting = (id) => ({ kind: 'approval.waiting', device_id: id });
function assertNothingHappened(why) {
  assert.deepEqual(pushed, [], `${why}: a page was opened`);
  assert.deepEqual(replaced, [], `${why}: a page was opened`);
  assert.deepEqual(alerts, [], `${why}: a message was shown`);
  assert.equal(app.auth().computer.id, 'dev-1', `${why}: the computer was changed`);
  assert.equal(keychain.find('yu_selected_computer')?.value, 'dev-1', `${why}: another computer was stored as the chosen one`);
}
/** The waiting requests of `id` were opened, once; with the lock on, locking and unlocking does not open them again. */
async function assertOpenedOnce(id) {
  await until(() => pushed.length > 0).catch(() => assert.fail('the tap was forgotten: nothing opened once the app was unlocked'));
  assert.equal(app.auth().computer.id, id);
  await aMoment();
  assert.deepEqual(pushed, [TASKS]);
  phone.answer = 'success';
  await becomes('unlocked', 'the app is not open');
  if (app.settings().biometricEnabled) {
    app.lockAgain();
    await becomes('unlocked', 'the app did not open after the prompt was passed');
  }
  await aMoment();
  assert.deepEqual(pushed, [TASKS], 'the same tap was acted on again');
  assert.deepEqual(alerts, []);
  assert.equal(app.auth().computer.id, id);
}

for (const [which, id] of [['the current computer', 'dev-1'], ['another computer', 'dev-2']]) {
  finding('F-6', `a tap on a notification of ${which} waits until the locked app is unlocked`, async () => {
    await startLocked();
    tap(waiting(id));
    await aMoment();
    assertNothingHappened('while the app was locked');
    await app.pressUnlock();
    await aMoment();
    await becomes('locked', 'the app is not locked after the prompt was dismissed');
    assertNothingHappened('after the prompt was dismissed');
    // The prompt is on the screen for a while before it is passed.
    let duringPrompt;
    phone.answer = async () => {
      await aMoment();
      duringPrompt = { pushed: [...pushed], computer: app.auth().computer.id };
      return 'success';
    };
    await app.pressUnlock();
    assert.deepEqual(duringPrompt, { pushed: [], computer: 'dev-1' }, 'the tap was acted on while the prompt was up');
    await assertOpenedOnce(id);
  });
}

finding('F-6', 'tapping the same notification twice while the app is locked opens its requests once', async () => {
  await startLocked();
  tap(waiting('dev-2'));
  await aMoment();
  tap(waiting('dev-2'));
  await aMoment();
  assertNothingHappened('while the app was locked');
  await unlock();
  await assertOpenedOnce('dev-2');
});

for (const on of [true, false]) {
  finding('F-6', `a tap that starts the app waits until it is known whether the app is locked (lock ${on ? 'on' : 'off'})`, async () => {
    await app.settings().setBiometricEnabled(on);
    phone.answer = 'user_cancel';
    await start({
      beforeSettings: async () => {
        assert.equal(app.status(), 'pending');
        tap(waiting('dev-2'));
        await aMoment();
        assertNothingHappened('before the settings were read');
      },
    });
    if (on) {
      await becomes('locked', 'the app is not locked after the prompt was dismissed');
      await aMoment();
      assertNothingHappened('while the app was locked');
      await unlock();
    }
    await assertOpenedOnce('dev-2');
  });
}

finding('F-6', 'a tap that waited for the unlock says why when its computer cannot be reached', async () => {
  offline = ['dev-2'];
  await startLocked();
  tap(waiting('dev-2'));
  await aMoment();
  assertNothingHappened('while the app was locked');
  await unlock();
  await until(() => alerts.length > 0).catch(() => assert.fail('nothing told the user that the switch failed'));
  await aMoment();
  assert.deepEqual(alerts.map(({ title, message }) => ({ title, message })), [{ title: 'PC dev-2', message: 'Your computer is offline.' }]);
  assert.deepEqual(pushed, [], 'the page opened with the requests of another computer');
  assert.equal(app.auth().computer.id, 'dev-1');
});
