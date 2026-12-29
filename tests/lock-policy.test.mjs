// F-8: when the app lock asks for authentication (lib/lockPolicy.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { finding, repo } from './support/harness.mjs';

const { shouldRequireAuth } = await repo('lib/lockPolicy.ts');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const backgrounded = Date.parse('2026-12-27T12:00:00Z');
const decide = (input) => shouldRequireAuth({ enabled: true, lastBackgroundedAt: backgrounded, isColdStart: false, ...input });

test('the lock follows the timeout the user chose', () => {
  assert.equal(decide({ timeoutMs: 0, now: backgrounded + 5 * MINUTE }), true);
  assert.equal(decide({ timeoutMs: 10 * MINUTE, now: backgrounded + 5 * MINUTE }), false);
  assert.equal(decide({ timeoutMs: 10 * MINUTE, now: backgrounded + 10 * MINUTE }), true);
  assert.equal(decide({ timeoutMs: 10 * MINUTE, now: backgrounded + 2 * HOUR, isColdStart: true }), true);
  assert.equal(decide({ timeoutMs: 10 * MINUTE, now: backgrounded + 5 * MINUTE, enabled: false }), false);
});

test('a flicker shorter than 800 ms does not lock a running app', () => {
  assert.equal(decide({ timeoutMs: 0, now: backgrounded }), false);
  assert.equal(decide({ timeoutMs: 0, now: backgrounded + 300 }), false);
  assert.equal(decide({ timeoutMs: 0, now: backgrounded + 800 }), true);
});

test('with no record of leaving the app, a cold start locks and a running app does not', () => {
  assert.equal(decide({ timeoutMs: 4 * HOUR, now: backgrounded, lastBackgroundedAt: null, isColdStart: true }), true);
  assert.equal(decide({ timeoutMs: 0, now: backgrounded, lastBackgroundedAt: null }), false);
});

test('the lock stays off when it is disabled, whatever the clock says', () => {
  assert.equal(decide({ timeoutMs: 0, now: backgrounded - HOUR, enabled: false }), false);
  assert.equal(decide({ timeoutMs: 0, now: backgrounded - HOUR, enabled: false, isColdStart: true }), false);
});

// A process that has just started cannot tell how long the app was away: the stored moment
// is compared with a clock that whoever holds the phone can set. With the lock on it asks.
for (const timeoutMs of [10 * MINUTE, 4 * HOUR]) {
  for (const [what, away] of [['at once', 0], ['a second later', 1000], ['five minutes later', 5 * MINUTE]]) {
    finding('F-8', `a cold start ${what} locks (timeout ${timeoutMs / MINUTE} min)`, () => {
      assert.equal(decide({ timeoutMs, now: backgrounded + away, isColdStart: true }), true);
    });
  }
}

// "Now" earlier than the moment the app was left means the clock was set back:
// the time away is unknown, so the app must ask. There is no smallest step.
for (const timeoutMs of [0, 10 * MINUTE, 4 * HOUR]) {
  for (const isColdStart of [false, true]) {
    for (const [what, back] of [['1 ms', 1], ['500 ms', 500], ['799 ms', 799], ['two seconds', 2000], ['one hour', HOUR], ['a year', 365 * 24 * HOUR]]) {
      // With "Immediately" a cold start already locks; the other cases are the finding.
      const check = timeoutMs === 0 && isColdStart ? test : (title, fn) => finding('F-8', title, fn);
      check(`a clock set back ${what} locks (timeout ${timeoutMs / MINUTE} min, ${isColdStart ? 'cold start' : 'running'})`, () => {
        assert.equal(decide({ timeoutMs, now: backgrounded - back, isColdStart }), true);
      });
    }
  }
}
