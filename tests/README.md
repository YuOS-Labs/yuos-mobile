# Tests

```
npm test                          # everything
npm test -- tests/noise.test.mjs  # one file
npm test -- --strict F-2,F-4      # also enforce the tests for these findings
npm test -- --strict all          # enforce every test
```

Needs `npm ci`. No device, emulator or Expo build is involved. The loader uses
`module.registerHooks`, which Node has from 22.15; the tests have only been run
on Node 24.

`--strict` takes finding ids that have tests among the files of the run. A
wrong id, a missing value, an unknown option or a file that is not a test file
stops the run with exit code 2. So does a run in which a finding that is to be
enforced registered no test: `finding()` reports every test it registers to the
runner, which compares afterwards. One test may take two minutes and the whole
run fifteen; after that it is stopped and counted as failed.

## How it works

The tests run the app's own TypeScript under Node's built-in test runner.
`loader.mjs` transpiles `.ts` files as they are imported and replaces the native
modules with the stand-ins in `stubs/`:

| Stand-in | What it does |
|---|---|
| `stubs/expo-secure-store.mjs` | keychain kept in memory, one set of items per `keychainService`; records the options of each write |
| `stubs/expo-file-system.mjs` | files kept in memory; joins paths with the library's own code; a file or folder needs its parent folder unless it is created with `intermediates` |
| `stubs/react-native.mjs` | `Platform`, `Share` (records what was shared) and `Alert` (records the alerts shown) |
| `stubs/expo-router.mjs` | `router`: records where the app asked to go |
| `stubs/expo-notifications.mjs` | the notification the user tapped last; a test taps one with `tap(data)` |
| `stubs/expo-*.mjs` | the few other calls the tested modules make |
| `stubs/local/*.mjs` | stand-ins for modules of this repository; a test opts in with `replace()` |

The fake cloud can also stage the moments that are hard to hit by hand: `holding()`
keeps a computer's answer to a handshake back until the test releases it, the
`upgrade` hook keeps a relay socket connecting, a promise returned from `api`
keeps an HTTP answer back (`gate()` in `support/harness.mjs` makes one), and
`startLan()` is the computer as it is reached directly on the local network.
`phone.closeWhileConnecting = 'ignore'` makes the phone's sockets behave as on
Android, where `close()` does nothing until a socket has opened. The keychain
stand-in has a `latency` setting for tests in which two writers must overlap, and
`failing.writes` and `failing.deletes` to make writes and deletions fail as a
locked or full keychain does; `failing.keys` does that for single items, and
`holdWrite(key)` keeps one write back until the test lets it go.
`phone.closing = 'stuck'` makes an open socket's close event stay away after
`close()`, as on a network where the other end never completes the closing.

`restart()` in `support/harness.mjs` loads the modules of this repository anew,
each with its own copy of everything it imports from the repository: what the
app has after its process was started again or a page was reloaded, with the
stored data still there and nothing in memory. Two of them at once are two tabs
of one browser. (`again()` does the same for a single module only.)

`support/fake-cloud.mjs` is a cloud server and a computer for the phone to talk
to over real local sockets. `support/noise-ref.mjs` is a second implementation
of the Noise handshakes, written from the specification.

`support/hooks.mjs` runs one React hook, or a component that renders nothing,
without a renderer: `mount(useHook)` calls it, runs its effects, and calls it
again when a store it reads or a state it holds changes. Pages and components
that draw something are not run by these tests; what they do is read in code
review.

`stubs/expo-local-authentication.mjs` is the phone's own screen lock: `device`
says whether it has a sensor, an enrolled face or fingerprint and a passcode, and
what the person holding it does at a prompt; `prompts` lists the prompts that
reached the screen. `appState()` in `stubs/react-native.mjs` moves the app to the
background and back. `app-lock.test.mjs` takes over the phone's two clocks, the
date and time (`Date.now()`) and the process's own (`performance.now()`), to set
one back without the other.

Tests put the app into a state through the app's own functions (sign in, claim
a computer, connect) and not by writing stored records by hand, so they do not
depend on how the app lays out what it stores. The exceptions are the tests
about records written by earlier versions of the app.

What this cannot show: how screens look, what the real keychain or file system
does, and anything in the Swift and Kotlin code.

## Tests for audit findings

Tests named `F-<n>: …` belong to a finding of the security audit. Until a
finding is fixed its tests are marked "todo": they run and their failures are
printed, but they do not fail the run. `fixed.json` lists the findings whose
tests are enforced. When a fix lands, its finding is added there. A test for a
finding is written with `finding('F-<n>', title, fn)` from `support/harness.mjs`.
Numbers from 101 on are not from the audit: they are findings of the reviews
that look at a whole stage of fixes at once (F-105 is the fifth finding of the
review of the first stage). F-102, F-103, F-104, F-106 and F-109 are in
`auth-store.test.mjs` and `approval-taps.test.mjs`. The second review of that
stage went on counting at 13: F-113 and F-114 are in `transfers-target.test.mjs`,
and F-121 tracks the deferred card display checks in that file and `file-card.test.mjs`.
F-115 and F-118 to F-120 (signing out, and choosing a computer twice at once) are
in `auth-store.test.mjs` and `approval-taps.test.mjs`.

A "todo" test that fails today shows the problem; the same test passing is the
check that a fix works.

The tests say what the app must do, not how. Where a number had to be chosen
it is an outer bound (connecting to a computer that never answers the handshake
must fail within 25 seconds). Where the app shows a message, the tests only
rule out what must not be in it; whether the words tell the user what to do
next is read in code review. The exception is `transfers-target.test.mjs`: what
a transfer says when it stops because the user left its computer is checked
word for word.

`transfers-target.test.mjs` does not sit through the pauses of a transfer that
is trying again (up to a minute): while it watches one, timers of 400 ms or
more are kept back and then run at once. `downloads.test.mjs` runs the
transfers against a stand-in for `services/api.ts`
(`stubs/local/services__api.mjs`), which has to offer whatever
`services/transfers.ts` imports from it.

For F-2, records written by earlier versions of the app follow a decision of
the project owner, written down in `cloud-trust.test.mjs`: a computer the phone
had connected to, or had scanned and not connected to yet, is not scanned again.

F-12 covers handshake timeouts, unanswered text and file requests, closure and
reconnection, normal completion, cancellation and streams with ongoing data.
F-122 covers periodic idle GET /api/meta checks, healthy connection reuse,
closure within three minutes of silence and reconnection on demand. Long
pauses in a chat stream remain outside this coverage.

F-14 covers cleanup when a computer is removed or forgotten. Its chat state
is covered by `computer-cleanup.test.mjs`, downloads by F-123 in
`download-cleanup.test.mjs`, and phone approval records and native entries
by F-124 in `approval-cleanup.test.mjs`.

F-11 (M6 protocol section 5.4) is covered by `notification-v2.test.mjs`: which
computers the app shares with the notification extension, and which computer a
tapped notification may open. A notification without a listed `device_id` opens
nothing.

## Noise test vectors

`vectors/noise-official.json` holds the published vectors for
`Noise_IK_25519_ChaChaPoly_SHA256` and `Noise_N_25519_ChaChaPoly_SHA256`, copied
unchanged from the [snow](https://github.com/mcginty/snow) repository
(`tests/vectors/cacophony.txt` and `tests/vectors/snow.txt`).

Those vectors use a prologue and the app's `initiate()` does not take one, so
`noise.test.mjs` works in two steps: the reference implementation must
reproduce the published vectors, and the app's code must then match the
reference byte for byte. The app's `CipherState` is also run directly on the
published transport messages.

`vectors/sealed-push-v2.json` is the public synthetic example for M6 protocol
section 5.6: `0x02 || Noise_X_25519_ChaChaPoly_SHA256` with the prologue
`yuos-push-v2`. It was generated with snow. Its keys are fixed repeated bytes
and are only for offline tests, never for real notifications. The file is an
exact copy and must stay unchanged. `notification-v2-vector.test.mjs` computes
the same envelope with the reference implementation and opens it again.

`vectors/sealed-push.json` holds known answers for the previous format (`0x01`,
`Noise_N`). It is kept only for the historical test in `noise.test.mjs`. These
tests do not run the Swift code.
