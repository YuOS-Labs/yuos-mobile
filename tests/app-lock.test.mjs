// F-8 and F-23: the app lock as the app runs it (hooks/useBiometricLock.ts), from
// opening the app to coming back to it, on a phone whose clocks the test moves.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { finding, restart } from './support/harness.mjs';
import { mount } from './support/hooks.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';
import { device, prompts, reset as resetDevice } from './stubs/expo-local-authentication.mjs';
import { appKilled, appState } from './stubs/react-native.mjs';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

// The phone's two clocks. `wall` is the date and time, which whoever holds the phone can
// set (Date.now()); `process` only runs forward and starts over with the app's process
// (performance.now()).
const clock = { wall: 0, process: 0 };
const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...args) { if (args.length) super(...args); else super(clock.wall); }
  static now() { return clock.wall; }
};
Object.defineProperty(globalThis.performance, 'now', { configurable: true, writable: true, value: () => clock.process });
/** Time passes: both clocks move on. */
const pass = (ms) => { clock.wall += ms; clock.process += ms; };
/** Someone opens the phone's settings and puts the date and time back. */
const setBack = (ms) => { clock.wall -= ms; };
/** The phone sleeps: the time of day moves on, the process stands still. */
const sleepFor = (ms) => { clock.wall += ms; };

const real = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Waits until `check()` holds; fails with `what` after a second and a half. */
async function eventually(check, what) {
  // The tests move Date.now(), so the wait is measured on a clock they leave alone.
  for (const end = process.hrtime.bigint() + 1_500_000_000n; process.hrtime.bigint() < end;) {
    if (check()) return;
    await real(5);
  }
  assert.fail(what);
}

const COMPUTER = { id: 'dev-1', kind: 'cloud', baseUrl: '', hostname: 'desk', model: '', provider: '', version: '' };

let app = null;
/**
 * Starts the app's process: every module anew, what the keychain holds still
 * there. The user is signed in; the test sets that directly, because signing in
 * needs a computer to talk to and the lock only looks at who is signed in.
 */
async function open() {
  appKilled();
  clock.process = 40;
  const load = restart();
  const { useAuthStore } = await load('stores/authStore.ts');
  const { useSettingsStore } = await load('stores/settingsStore.ts');
  const { useLockStore } = await load('stores/lockStore.ts');
  const lock = await load('hooks/useBiometricLock.ts');
  useAuthStore.setState({ isAuthenticated: true, isLoading: false, computer: COMPUTER });
  await useSettingsStore.getState().loadSettings({ userId: COMPUTER.id });
  mount(lock.useBiometricLock);
  app = {
    status: () => useLockStore.getState().status,
    settings: () => useSettingsStore.getState(),
    retry: lock.requestBiometricUnlock,
    prove: lock.attemptBiometricAuth,
  };
  await eventually(() => !['pending', 'unlocking'].includes(app.status()), 'the app never decided whether to lock');
  return app;
}
/**
 * Starts the app's process in the order the app itself does: the lock is mounted first,
 * then the app finds out who is signed in, then it reads that computer's settings.
 * Returns the lock's states from the start on, as they come.
 */
async function start({ signedIn = true } = {}) {
  appKilled();
  clock.process = 40;
  const load = restart();
  const { useAuthStore } = await load('stores/authStore.ts');
  const { useSettingsStore } = await load('stores/settingsStore.ts');
  const { useLockStore } = await load('stores/lockStore.ts');
  const lock = await load('hooks/useBiometricLock.ts');
  const seen = [useLockStore.getState().status];
  useLockStore.subscribe((state) => { if (state.status !== seen.at(-1)) seen.push(state.status); });
  app = {
    status: () => useLockStore.getState().status,
    settings: () => useSettingsStore.getState(),
    retry: lock.requestBiometricUnlock,
    prove: lock.attemptBiometricAuth,
  };
  mount(lock.useBiometricLock);
  await real(5);
  useAuthStore.setState(signedIn ? { isAuthenticated: true, isLoading: false, computer: COMPUTER } : { isAuthenticated: false, isLoading: false, computer: null });
  await real(5);
  await useSettingsStore.getState().loadSettings({ userId: signedIn ? COMPUTER.id : null });
  return seen;
}
/** A phone on which the user switched the lock on some time ago, the app closed. */
async function phoneWithLock(timeoutMs) {
  await open();
  await app.settings().setBiometricEnabled(true);
  await app.settings().setBiometricLockTimeoutMs(timeoutMs);
  pass(MINUTE);
}
/** The user leaves the app for another one or the home screen. */
async function leave() {
  await appState('inactive');
  await appState('background');
}
const comeBack = () => appState('active');

/** The app covers itself and asks; `shown` is how many prompts there were before. */
async function assertAsks(shown, why) {
  await eventually(() => prompts.length > shown, why);
  await real(30);
  assert.equal(prompts.length, shown + 1, 'the app asked more than once');
}
/** The app stays open and asks nothing. */
async function assertStaysOpen(shown, why) {
  await real(60);
  assert.equal(app.status(), 'unlocked', why);
  assert.equal(prompts.length, shown, why);
}
/** Opens the app on a phone with the lock on and passes the prompt. */
async function openAndUnlock() {
  device.answer = 'success';
  await open();
  await eventually(() => app.status() === 'unlocked', 'the app did not open after the prompt was passed');
}

beforeEach(() => {
  keychain.reset();
  keychain.latency.ms = 0;
  resetDevice();
  clock.wall = RealDate.parse('2026-12-27T12:00:00Z');
});

test('with the lock off the app opens and stays open', async () => {
  await open();
  assert.equal(app.status(), 'unlocked');
  await leave();
  pass(HOUR);
  await comeBack();
  await assertStaysOpen(0, 'the app locked although the lock is off');
});

test('opening the app with the lock on asks, and only passing opens it', async () => {
  await phoneWithLock(0);
  device.answer = 'user_cancel';
  await open();
  await assertAsks(0, 'the app opened without asking');
  assert.equal(prompts[0].with, 'biometrics');
  // Someone whose face or finger is not read can still type the passcode.
  assert.notEqual(prompts[0].disableDeviceFallback, true, 'the prompt rules out the passcode');
  await eventually(() => app.status() === 'locked', 'the app is not locked after the prompt was dismissed');
  assert.equal(await app.retry(), false);
  assert.equal(app.status(), 'locked');
  device.answer = 'success';
  assert.equal(await app.retry(), true);
  assert.equal(app.status(), 'unlocked');
  assert.equal(prompts.length, 3);
});

test('coming back within the chosen time does not ask; after it, it does', async () => {
  await phoneWithLock(10 * MINUTE);
  await openAndUnlock();
  await leave();
  pass(5 * MINUTE);
  await comeBack();
  await assertStaysOpen(1, 'the app locked after 5 of 10 minutes');

  await leave();
  pass(10 * MINUTE);
  device.answer = 'user_cancel';
  await comeBack();
  await assertAsks(1, 'the app did not lock after 10 of 10 minutes');
  await eventually(() => app.status() === 'locked', 'the app is not locked after the prompt was dismissed');
});

test('short absences do not add up', async () => {
  await phoneWithLock(10 * MINUTE);
  await openAndUnlock();
  for (const n of [1, 2, 3, 4]) {
    await leave();
    pass(4 * MINUTE);
    await comeBack();
    await assertStaysOpen(1, `the app locked after absence ${n} of 4 minutes`);
    pass(MINUTE);
  }
});

test('with "Immediately", a glance elsewhere does not ask and two seconds away do', async () => {
  await phoneWithLock(0);
  await openAndUnlock();
  // The control centre, a banner, the system's own Face ID sheet.
  await appState('inactive');
  pass(3 * SECOND);
  await comeBack();
  await assertStaysOpen(1, 'the app locked although it was never left');
  await leave();
  pass(300);
  await comeBack();
  await assertStaysOpen(1, 'the app locked after 300 ms');

  await leave();
  pass(2 * SECOND);
  await comeBack();
  await assertAsks(1, 'the app did not lock after two seconds away');
});

test('a phone that slept while the app was left counts the time it slept', async () => {
  await phoneWithLock(10 * MINUTE);
  await openAndUnlock();
  await leave();
  pass(SECOND);
  sleepFor(20 * MINUTE);
  await comeBack();
  await assertAsks(1, 'the app did not lock after 20 minutes, most of them asleep');
});

test('when the phone cannot ask at all, the app stays locked', async () => {
  await phoneWithLock(0);
  device.broken = true;
  await open();
  await eventually(() => app.status() === 'locked', 'the app is not locked');
  assert.equal(await app.retry(), false);
  assert.equal(app.status(), 'locked');
  assert.equal(await app.prove(), false);
});

// F-8. The time away is measured twice, by the date and time and by the process's own
// clock, and the longer one counts. A date and time before the moment the app was left
// means the clock was set back: the app asks.
for (const [timeout, timeoutMs] of [['Immediately', 0], ['After 10 minutes', 10 * MINUTE], ['After 4 hours', 4 * HOUR]]) {
  finding('F-8', `leaving the app, setting the clock back an hour and coming back asks ("${timeout}")`, async () => {
    await phoneWithLock(timeoutMs);
    await openAndUnlock();
    await leave();
    pass(5 * HOUR);
    setBack(6 * HOUR);
    await comeBack();
    await assertAsks(1, 'the app stayed open with the clock set back to before it was left');
  });
}

finding('F-8', 'a clock set back to just after the app was left does not hide the time away', async () => {
  await phoneWithLock(10 * MINUTE);
  await openAndUnlock();
  await leave();
  pass(20 * MINUTE);
  setBack(19 * MINUTE);
  await comeBack();
  await assertAsks(1, 'the app stayed open after 20 minutes because the clock says one');
});

finding('F-8', 'a clock set back during a glance elsewhere asks too', async () => {
  await phoneWithLock(0);
  await openAndUnlock();
  await leave();
  pass(300);
  setBack(HOUR);
  await comeBack();
  await assertAsks(1, 'the app stayed open with the clock set back to before it was left');
});

finding('F-8', 'after the clock was set back and the prompt passed, the app works as before', async () => {
  await phoneWithLock(10 * MINUTE);
  await openAndUnlock();
  await leave();
  pass(MINUTE);
  setBack(HOUR);
  await comeBack();
  await assertAsks(1, 'the app stayed open with the clock set back');
  await eventually(() => app.status() === 'unlocked', 'the app did not open after the prompt was passed');
  // The clock stays where it was put. That must not lock the app again and again.
  await leave();
  pass(5 * MINUTE);
  await comeBack();
  await assertStaysOpen(2, 'the app locked after 5 of 10 minutes');
  await leave();
  pass(10 * MINUTE);
  await comeBack();
  await assertAsks(2, 'the app did not lock after 10 of 10 minutes');
});

for (const [what, away, back] of [
  ['five minutes later', 5 * MINUTE, 0],
  ['a second later', SECOND, 0],
  ['with the clock set back to a minute after the app was left', 6 * HOUR, 6 * HOUR - MINUTE],
  ['with the clock set back to before the app was left', 6 * HOUR, 7 * HOUR],
]) {
  finding('F-8', `ending the app and opening it again ${what} asks ("After 4 hours")`, async () => {
    await phoneWithLock(4 * HOUR);
    await openAndUnlock();
    await leave();
    // Let the moment of leaving reach the keychain before the process ends.
    await real(30);
    pass(away);
    setBack(back);
    device.answer = 'user_cancel';
    await open();
    await assertAsks(1, 'the app opened without asking');
    await eventually(() => app.status() === 'locked', 'the app is not locked after the prompt was dismissed');
  });
}

// F-8, from the review of its fix. Passing a prompt does not answer for time away that
// comes after it: when the answer reaches the app while it is in the background, or the
// app is left while it is still tidying up after the answer, the time away from then on
// counts.
finding('F-8', 'leaving the app while the prompt is up starts a new absence', async () => {
  await phoneWithLock(0);
  // The answer reaches the app after the person has left it for another app.
  device.answer = async () => { await leave(); return 'success'; };
  await open();
  await eventually(() => app.status() === 'unlocked', 'the app did not open after the prompt was passed');
  device.answer = 'user_cancel';
  pass(5 * HOUR);
  await comeBack();
  await assertAsks(1, 'the app stayed open after five hours away');
});

finding('F-8', 'leaving the app while the unlock button\'s prompt is up starts a new absence', async () => {
  await phoneWithLock(0);
  device.answer = 'user_cancel';
  await open();
  await eventually(() => app.status() === 'locked', 'the app is not locked after the prompt was dismissed');
  device.answer = async () => { await leave(); return 'success'; };
  assert.equal(await app.retry(), true);
  device.answer = 'user_cancel';
  pass(5 * HOUR);
  await comeBack();
  await assertAsks(2, 'the app stayed open after five hours away');
});

finding('F-8', 'leaving the app right after the unlock button\'s prompt was passed starts a new absence', async () => {
  await phoneWithLock(0);
  device.answer = 'user_cancel';
  await open();
  await eventually(() => app.status() === 'locked', 'the app is not locked after the prompt was dismissed');
  device.answer = 'success';
  // The keychain takes its time, as on a phone: the app is still tidying up when it is left.
  keychain.latency.ms = 15;
  const retry = app.retry();
  await eventually(() => prompts.length === 2, 'the unlock button did not ask');
  await real(5);
  await leave();
  assert.equal(await retry, true);
  keychain.latency.ms = 0;
  device.answer = 'user_cancel';
  pass(5 * HOUR);
  await comeBack();
  await assertAsks(2, 'the app stayed open after five hours away');
});

// F-8 and F-23, from the second review. On Android 10 and earlier the system asks for the
// passcode on a screen of its own: the app is left ('background') while the person
// types and is back in front when they are done. That is not an absence to ask about
// again: the time away counts from the last prompt that was passed, when that is later
// than the moment the app was left. The answer and the return reach the app one right
// after the other, in either order.
const TYPING = 5 * SECOND;
/** A phone with a passcode only, the lock on "Immediately", the app locked after a dismissed prompt. */
async function lockedPasscodePhone() {
  await phoneWithLock(0);
  device.biometrics = false;
  device.answer = 'user_cancel';
  await open();
  await eventually(() => app.status() === 'locked', 'the app is not locked after the prompt was dismissed');
}
/** The passcode screen: the app is left, the person types, the answer comes; the app is back in front after it. */
const typedThenBack = async () => { await leave(); pass(TYPING); return 'success'; };
/** The same, but the app is back in front just before the answer comes. */
const backThenTyped = async () => { await leave(); pass(TYPING); await comeBack(); return 'success'; };

finding('F-23', 'a passcode typed on the system\'s own screen opens the app, and the app does not ask again', async () => {
  await phoneWithLock(0);
  device.biometrics = false;
  device.answer = typedThenBack;
  await open();
  await eventually(() => app.status() === 'unlocked', 'the app did not open after the passcode was typed');
  await comeBack();
  await assertStaysOpen(1, 'the app locked again although the passcode had just been typed');
});

finding('F-23', 'the same when the app is back in front just before the answer comes', async () => {
  await phoneWithLock(0);
  device.biometrics = false;
  device.answer = backThenTyped;
  await open();
  await eventually(() => app.status() === 'unlocked', 'the app did not open after the passcode was typed');
  await assertStaysOpen(1, 'the app locked again although the passcode had just been typed');
});

finding('F-23', 'the unlock button\'s passcode screen opens the app, and the app does not ask again', async () => {
  await lockedPasscodePhone();
  device.answer = typedThenBack;
  assert.equal(await app.retry(), true);
  await comeBack();
  await assertStaysOpen(2, 'the app locked again although the passcode had just been typed');
});

finding('F-23', 'the same when the app is back in front just before the answer comes (unlock button)', async () => {
  await lockedPasscodePhone();
  device.answer = backThenTyped;
  assert.equal(await app.retry(), true, 'a passcode that was typed correctly was turned down');
  await assertStaysOpen(2, 'the app locked again although the passcode had just been typed');
});

finding('F-23', 'the same when the app is back in front while it is still tidying up (unlock button)', async () => {
  await lockedPasscodePhone();
  device.answer = typedThenBack;
  keychain.latency.ms = 15;
  const retry = app.retry();
  await eventually(() => prompts.length === 2, 'the unlock button did not ask');
  await real(5);
  await comeBack();
  assert.equal(await retry, true, 'a passcode that was typed correctly was turned down');
  keychain.latency.ms = 0;
  await assertStaysOpen(2, 'the app locked again although the passcode had just been typed');
});

finding('F-23', 'after a passcode typed on the system\'s own screen, a real absence asks again', async () => {
  await phoneWithLock(0);
  device.biometrics = false;
  device.answer = typedThenBack;
  await open();
  await eventually(() => app.status() === 'unlocked', 'the app did not open after the passcode was typed');
  await comeBack();
  await assertStaysOpen(1, 'the app locked again although the passcode had just been typed');
  device.answer = 'user_cancel';
  await leave();
  pass(2 * SECOND);
  await comeBack();
  await assertAsks(1, 'the app stayed open after two seconds away');
});

// Switching the lock on asks first, on the same passcode screen.
for (const [order, screen] of [['after', typedThenBack], ['just before', backThenTyped]]) {
  finding('F-23', `switching the lock on with the passcode does not lock the app at once (back in front ${order} the answer)`, async () => {
    await open();
    device.biometrics = false;
    device.answer = screen;
    assert.equal(await app.prove(), true);
    await app.settings().setBiometricEnabled(true);
    await app.settings().setBiometricLockTimeoutMs(0);
    if (screen === typedThenBack) await comeBack();
    await assertStaysOpen(1, 'the app locked itself right after the lock was switched on');
    // A glance at the notifications a while later is no absence either.
    pass(MINUTE);
    await appState('inactive');
    await comeBack();
    await assertStaysOpen(1, 'a glance elsewhere locked the app');
  });
}

finding('F-8', 'time away while the lock was off does not count once it is on', async () => {
  await open();
  await leave();
  pass(HOUR);
  await comeBack();
  await app.settings().setBiometricEnabled(true);
  await app.settings().setBiometricLockTimeoutMs(0);
  pass(MINUTE);
  await appState('inactive');
  await comeBack();
  await assertStaysOpen(0, 'a glance elsewhere locked the app');
});

// A prompt that is still up when the person comes back decides by its answer.
test('a prompt passed after coming back from a long absence opens the app', async () => {
  await phoneWithLock(0);
  let answer;
  device.answer = () => new Promise((resolve) => { answer = resolve; });
  await open().catch(() => {});
  await eventually(() => prompts.length === 1 && app.status() === 'unlocking', 'the app did not ask');
  await leave();
  pass(5 * HOUR);
  await comeBack();
  await real(30);
  assert.equal(app.status(), 'unlocking');
  answer('success');
  await eventually(() => app.status() === 'unlocked', 'the app did not open after the prompt was passed');
  await assertStaysOpen(1, 'the app locked again although the prompt had just been passed');
});

test('a prompt dismissed after coming back from a long absence leaves the app locked', async () => {
  await phoneWithLock(0);
  let answer;
  device.answer = () => new Promise((resolve) => { answer = resolve; });
  await open().catch(() => {});
  await eventually(() => prompts.length === 1 && app.status() === 'unlocking', 'the app did not ask');
  await leave();
  pass(5 * HOUR);
  await comeBack();
  answer('user_cancel');
  await eventually(() => app.status() === 'locked', 'the app is not locked after the prompt was dismissed');
});

finding('F-8', 'the same when the app is back in front before it has finished tidying up', async () => {
  await phoneWithLock(0);
  device.answer = 'user_cancel';
  await open();
  await eventually(() => app.status() === 'locked', 'the app is not locked after the prompt was dismissed');
  device.answer = 'success';
  keychain.latency.ms = 15;
  const retry = app.retry();
  await eventually(() => prompts.length === 2, 'the unlock button did not ask');
  device.answer = 'user_cancel';
  await real(5);
  await leave();
  pass(5 * HOUR);
  await comeBack();
  await retry;
  keychain.latency.ms = 0;
  await assertAsks(2, 'the app stayed open after five hours away');
});

// F-8, from the review of its fix. As the app starts, it knows which computer it is on
// before it has read that computer's settings. Until it has, it cannot know whether the
// lock is on, and must not say "unlocked": the page behind would be drawn.
for (const slow of [0, 15]) {
  finding('F-8', `starting the app with the lock on never passes through "unlocked" (keychain answers in ${slow} ms)`, async () => {
    await phoneWithLock(0);
    device.answer = 'user_cancel';
    keychain.latency.ms = slow;
    const seen = await start();
    await eventually(() => prompts.length === 1 && app.status() === 'locked', 'the app did not ask and lock');
    keychain.latency.ms = 0;
    assert.ok(!seen.includes('unlocked'), `the app was unlocked on the way: ${seen.join(' → ')}`);
  });
}

test('starting the app with the lock off opens it once the settings are read', async () => {
  await open();
  keychain.latency.ms = 15;
  const seen = await start();
  await eventually(() => app.status() === 'unlocked', 'the app did not open');
  keychain.latency.ms = 0;
  assert.equal(prompts.length, 0);
  assert.ok(!seen.includes('locked'));
});

test('starting the app with nobody signed in opens it', async () => {
  const seen = await start({ signedIn: false });
  await eventually(() => app.status() === 'unlocked', 'the app did not open');
  assert.ok(!seen.includes('locked'));
});

// F-23. A lock that is on asks for something. Without a face or fingerprint that is
// the phone's passcode; with no screen lock at all there is nothing to ask, so the app
// stays locked and the lock cannot be switched on.
for (const [phone, set] of [
  ['with no face or fingerprint enrolled', () => { device.biometrics = false; }],
  ['without a sensor', () => { device.hardware = false; device.biometrics = false; }],
]) {
  finding('F-23', `on a phone ${phone} the lock asks for the passcode`, async () => {
    await phoneWithLock(0);
    set();
    device.answer = 'user_cancel';
    await open();
    await assertAsks(0, 'the app opened without asking for anything');
    assert.equal(prompts[0].with, 'passcode');
    await eventually(() => app.status() === 'locked', 'the app is not locked after the passcode prompt was dismissed');
    assert.equal(await app.retry(), false);
    assert.equal(app.status(), 'locked');
    device.answer = 'success';
    assert.equal(await app.retry(), true);
    assert.equal(app.status(), 'unlocked');

    // Coming back to the app is the same.
    await leave();
    pass(MINUTE);
    device.answer = 'user_cancel';
    await comeBack();
    await assertAsks(3, 'the app stayed open without asking for anything');
    await eventually(() => app.status() === 'locked', 'the app is not locked after the passcode prompt was dismissed');
  });

  finding('F-23', `on a phone ${phone} switching the lock on takes the passcode`, async () => {
    await open();
    set();
    device.answer = 'user_cancel';
    assert.equal(await app.prove(), false, 'a dismissed passcode prompt counted as passed');
    assert.equal(prompts.length, 1, 'nothing was asked');
    device.answer = 'success';
    assert.equal(await app.prove(), true);
    assert.equal(prompts.length, 2);
  });
}

finding('F-23', 'on a phone with no screen lock at all a lock that is on stays locked', async () => {
  await phoneWithLock(0);
  Object.assign(device, { biometrics: false, passcode: false });
  await open();
  await eventually(() => app.status() === 'locked', 'the app is not locked');
  await real(60);
  assert.equal(app.status(), 'locked', 'the app opened although nothing could be asked');
  assert.equal(await app.retry(), false);
  assert.equal(app.status(), 'locked');

  // Once the phone has a passcode again, that opens the app.
  device.passcode = true;
  assert.equal(await app.retry(), true);
  assert.equal(app.status(), 'unlocked');
});

finding('F-23', 'on a phone with no screen lock at all the lock cannot be switched on', async () => {
  await open();
  Object.assign(device, { biometrics: false, passcode: false });
  assert.equal(await app.prove(), false);
  assert.equal(prompts.length, 0);
});
