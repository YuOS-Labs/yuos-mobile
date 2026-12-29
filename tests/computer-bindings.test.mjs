// F-1a, M6 §§4.3–4.6. A direct pairing has succeeded. A cloud claim still needs a handshake.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { b64, repo } from './support/harness.mjs';

const { parsePairingScan } = await repo('lib/pairingScan.ts');
const { parsePairingClaim } = await repo('lib/pairingClaim.ts');
const bindings = await repo('lib/computerBindings.ts');

// Two synthetic X25519 public keys. Even the names are the same.
const desk = {
  id: 'pc:6948a62d732998ec29df50d46f4c191d', name: 'Studio',
  pc_public_key: 't6exQcqtvAlTsVBdZEDqMaPKiF_I2C8h3TZsaiS4Gmw',
};
const laptop = {
  id: 'pc:a45caa4ac336f619977510daa9c04e3c', name: 'Studio',
  pc_public_key: 'bTXHrZe39HlBwaNbsUMP9GKHJeG-1T15B79dBPs2uxY',
};
const [lanSecret, first, second, fresh] = [1, 2, 3, 4].map((n) => b64(Buffer.alloc(32, n)));
const lan = { addresses: ['192.168.1.20:47913', '10.0.0.5:47913'], server: null };
const manual = { addresses: [], server: 'https://yu.example.test:8443/yu' };
const direct = { addresses: lan.addresses, server: manual.server };
// Only the scan results and device rows enter the binding operations.
const phone = {
  publicKey: 'Vc13phJxYCfULpIpxG1_9kI4rLtPatrbgJqJoutagks',
  account: { accountId: 'acct-17', email: 'tester@example.test', token: 'test-account-token' },
  lanCode: `yuos://lan?v=1&k=${desk.pc_public_key}&t=${lanSecret}&a=${lan.addresses.join(',')}`,
  cloudCode: `yuos://bind?p=pair-1&k=${desk.pc_public_key}&t=${first}`,
};
const scan = parsePairingScan(phone.lanCode);
const claim = parsePairingClaim(phone.cloudCode);
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 32);

test('F-1a control: the LAN scan and the cloud claim identify the same computer', () => {
  assert.deepEqual(scan, { kind: 'direct', pcPublicKey: desk.pc_public_key, secret: lanSecret, addresses: lan.addresses });
  assert.deepEqual(parsePairingScan(phone.cloudCode), { kind: 'cloud', pairingId: 'pair-1' });
  assert.deepEqual(claim, { pairingId: 'pair-1', pcPublicKey: scan.pcPublicKey, secret: first });
});

test('F-1a control: the fixed pc: ids use the raw 32 bytes of each public key', () => {
  for (const { id, pc_public_key } of [desk, laptop]) {
    const bytes = Buffer.from(pc_public_key, 'base64url');
    assert.equal(bytes.length, 32);
    assert.equal(id, `pc:${digest(bytes)}`);
    assert.notEqual(id, `pc:${digest(pc_public_key)}`);
  }
});

const behavior = (title, fn) => test(`F-1a bindings: ${title}`, fn);

function pure(name) {
  return (...args) => {
    assert.equal(typeof bindings[name], 'function', `Missing expected export ${name} from lib/computerBindings.ts`);
    const inputs = structuredClone(args);
    const result = bindings[name](...inputs);
    assert.deepEqual(inputs, args, `${name} changed its inputs`);
    return result;
  };
}
const computerId = pure('computerId');
const addDirect = pure('addDirect');
const claimCloud = pure('claimCloud');
const refreshBindings = pure('refreshBindings');
const detachChannel = pure('detachChannel');

// Compare all fields, ignoring order and the spelling of absent optional flags.
const byId = (rows) => rows.toSorted((a, b) => a.id.localeCompare(b.id));
function normalized(computers) {
  const copy = structuredClone(computers);
  for (const { direct, cloud } of copy) {
    if (direct) direct.addresses.sort();
    if (cloud) {
      cloud.superseded.sort();
      if (cloud.keyChanged === undefined) cloud.keyChanged = false;
      if (cloud.bindSecret === undefined) delete cloud.bindSecret;
    }
  }
  return byId(copy);
}
function expectComputers(actual, expected) {
  assert.deepEqual(normalized(actual), normalized(expected));
}
function expectList(result, computers, other) {
  expectComputers(result.computers, computers);
  assert.deepEqual(byId(result.other), byId(other));
}

const d1 = { id: 'dev-1', name: desk.name, pc_public_key: desk.pc_public_key, online: false };
const d2 = { ...d1, id: 'dev-2', online: true };
const stranger = { ...d1, id: 'dev-3', name: 'Another phone' };
const d4 = { ...d2, id: 'dev-4', pc_public_key: laptop.pc_public_key };
const local = { ...desk, direct, cloud: null };
const pending1 = { device_id: d1.id, superseded: [], online: false, scanned: true, authorized: false, bindSecret: first };
const pending2 = { ...pending1, device_id: d2.id, superseded: [d1.id], online: true, bindSecret: second };
const trusted = { device_id: d2.id, superseded: [d1.id], online: true, scanned: true, authorized: true };
const both = { ...local, cloud: trusted };
const otherPC = { ...laptop, direct: null, cloud: { ...trusted, device_id: d4.id, superseded: [] } };
const input = (channel) => ({ name: desk.name, pc_public_key: scan.pcPublicKey, ...channel });

behavior('computerId returns the fixed lowercase ids for two different keys', () => {
  for (const { id, pc_public_key } of [desk, laptop]) {
    const actual = computerId(pc_public_key);
    assert.match(actual, /^pc:[0-9a-f]{32}$/);
    assert.equal(actual, id);
    assert.equal(actual, `pc:${digest(Buffer.from(pc_public_key, 'base64url'))}`);
  }
});

for (const [label, start, next] of [['LAN', lan, manual], ['manual', manual, lan]]) {
  behavior(`${label} pairing works alone and keeps both addresses after the other pairing`, () => {
    const added = addDirect([], input(start));
    expectComputers(added, [{ ...local, direct: start }]);
    expectComputers(addDirect(added, input(next)), [local]);
  });

  behavior(`adding ${label} to a cloud-only computer keeps its pending claim or authorization`, () => {
    for (const cloud of [pending1, trusted]) {
      const current = [{ ...desk, direct: null, cloud }];
      expectComputers(addDirect(current, input(start)), [{ ...desk, direct: start, cloud }]);
    }
  });
}

behavior('a new LAN scan replaces the LAN list but keeps the server and cloud authorization', () => {
  const updated = { addresses: ['172.16.0.12:47913'], server: null };
  const result = addDirect([otherPC, both], input(updated));
  expectComputers(result, [otherPC, { ...both, direct: { ...direct, addresses: updated.addresses } }]);
});

behavior('a new manual server only replaces the LAN addresses if it supplies some', () => {
  const server = 'https://new.example.test/yu';
  const result = addDirect([both], input({ addresses: [], server }));
  expectComputers(result, [{ ...both, direct: { ...direct, server } }]);
  const updated = { addresses: ['10.0.0.12:47913'], server };
  expectComputers(addDirect([both], input(updated)), [{ ...both, direct: updated }]);
});

behavior('a cloud scan alone saves the secret but grants no handshake authorization', () => {
  const added = claimCloud([], d1, claim.secret);
  expectComputers(added, [{ ...desk, direct: null, cloud: pending1 }]);
  expectComputers(addDirect(added, input({ addresses: scan.addresses, server: null })), [
    { ...desk, direct: lan, cloud: pending1 },
  ]);
});

behavior('a pending D1 followed by D2 keeps direct, D1 for cleanup and only the D2 secret', () => {
  const one = claimCloud([otherPC, local], d1, claim.secret);
  expectComputers(one, [otherPC, { ...local, cloud: pending1 }]);
  const two = claimCloud(one, d2, second);
  expectComputers(two, [otherPC, { ...local, cloud: pending2 }]);
  const repeated = claimCloud(two, d2, fresh);
  expectComputers(repeated, [otherPC, { ...local, cloud: { ...pending2, bindSecret: fresh } }]);
});

behavior('D1 appearing before or after D2, or disappearing, leaves the unfinished D2 claim intact', () => {
  const one = claimCloud([local], d1, first);
  const two = claimCloud(one, d2, second);
  const waiting = [{ ...local, cloud: pending2 }];
  expectList(refreshBindings(two, [d1, d2]), waiting, [d1]);
  expectList(refreshBindings(two, [d2, d1]), waiting, [d1]);
  expectList(refreshBindings(two, [d2]), waiting, []);
});

behavior('reclaiming a superseded id promotes it and keeps every other replaced id once', () => {
  const third = claimCloud([both], { ...d1, id: 'dev-5' }, second);
  expectComputers(third, [{ ...local, cloud: {
    ...pending1, device_id: 'dev-5', superseded: [d1.id, d2.id], bindSecret: second,
  } }]);
  const again = claimCloud(third, d1, fresh);
  expectComputers(again, [{ ...local, cloud: { ...pending1, superseded: [d2.id, 'dev-5'], bindSecret: fresh } }]);
});

behavior('even a previously authorized id needs a handshake for its new claim', () => {
  expectComputers(claimCloud([both], d2, second), [{ ...local, cloud: pending2 }]);
});

behavior('different computers with the same name stay separate in either channel', () => {
  expectComputers(addDirect([otherPC], input(lan)), [otherPC, { ...local, direct: lan }]);
  expectComputers(claimCloud([otherPC], d1, first), [otherPC, { ...desk, direct: null, cloud: pending1 }]);
});

const replacement = { ...d2, pc_public_key: laptop.pc_public_key };
behavior('claiming D2 with a new key moves only D2, without transferring trust or cleanup', () => {
  const moved = { ...laptop, direct: null, cloud: { ...pending2, superseded: [] } };
  expectComputers(claimCloud([both], replacement, second), [local, moved]);
  expectComputers(claimCloud([{ ...both, direct: null }], replacement, second), [moved]);
  const laptopLocal = { ...laptop, direct: manual, cloud: null };
  expectComputers(claimCloud([both, laptopLocal], replacement, second), [local, { ...moved, direct: manual }]);
  const previouslyClaimed = claimCloud([both, otherPC], replacement, second);
  expectComputers(previouslyClaimed, [local, { ...moved, cloud: { ...moved.cloud, superseded: [d4.id] } }]);
});

behavior('claiming a superseded id for another computer removes it from the old cleanup list', () => {
  const d5 = { ...d1, id: 'dev-5' };
  const claimed = [[d1, first], [d2, second], [d5, fresh]]
    .reduce((computers, [device, secret]) => claimCloud(computers, device, secret), [local, otherPC]);
  const cloud = { ...pending1, device_id: d5.id, superseded: [d1.id, d2.id], bindSecret: fresh };
  expectComputers(claimed, [{ ...local, cloud }, otherPC]);

  // Cleanup after a handshake with the old computer would delete D1, now the laptop's current id.
  const moved = claimCloud(claimed, { ...d1, pc_public_key: laptop.pc_public_key }, second);
  expectComputers(moved, [
    { ...local, cloud: { ...cloud, superseded: [d2.id] } },
    { ...laptop, direct: null, cloud: { ...pending1, superseded: [d4.id], bindSecret: second } },
  ]);
});

const current = { ...d2, name: 'Renamed', online: false };
const renamed = { ...both, name: current.name, cloud: { ...trusted, online: false } };
behavior('only the current device id updates the name and online status, in any list order', () => {
  for (const old of [d1, { ...d1, online: true }, { ...d1, pc_public_key: laptop.pc_public_key }]) {
    for (const rows of [[old, current, stranger], [stranger, current, old], [current, old, stranger]]) {
      expectList(refreshBindings([both], rows), [renamed], [old, stranger]);
    }
  }
  expectList(refreshBindings([both], [current]), [renamed], []);
});

behavior('a matching refresh keeps the pending secret and does not complete authorization', () => {
  const waiting = { ...local, cloud: pending2 };
  expectList(refreshBindings([waiting], [current, current]), [
    { ...renamed, cloud: { ...pending2, online: false } },
  ], []);
});

behavior('a missing current id never falls back to another id with the same key', () => {
  for (const rows of [[], [d1], [stranger, d1]]) {
    expectList(refreshBindings([both], rows), [local], rows);
    expectList(refreshBindings([{ ...both, direct: null }], rows), [], rows);
  }
});

behavior('other rows are deduplicated by id and cannot bind a direct-only or unknown computer', () => {
  const rows = [d1, stranger, { ...d1 }, d4, { ...d4 }];
  expectList(refreshBindings([], rows), [], [d1, stranger, d4]);
  expectList(refreshBindings([local], rows), [local], [d1, stranger, d4]);
  const duplicate = { ...d1, name: 'Updated', online: true };
  const result = refreshBindings([otherPC, both], [d4, d1, d2, duplicate]);
  expectComputers(result.computers, [both, otherPC]);
  assert.equal(result.other.length, 1);
  assert.ok([d1, duplicate].some((row) => isDeepStrictEqual(row, result.other[0])));
});

behavior('an earlier request cannot remove, rename or flag a newer claim but still refreshes another PC', () => {
  const waiting = { ...local, cloud: pending2 };
  const updated = { ...d4, name: 'Updated laptop', online: false };
  const refreshed = { ...otherPC, name: updated.name, cloud: { ...otherPC.cloud, online: false } };
  for (const stale of [[], [current], [replacement], [current, replacement]]) {
    const result = refreshBindings([otherPC, waiting], [d1, ...stale, updated], new Set([desk.id]));
    expectList(result, [waiting, refreshed], [d1]);
  }
  const bothNewer = new Set([desk.id, laptop.id]);
  expectList(refreshBindings([otherPC, waiting], [d1], bothNewer), [otherPC, waiting], [d1]);
});

const changed = { ...both, cloud: { ...trusted, keyChanged: true, authorized: false } };
behavior('a listed key change keeps the pinned key and direct channel and clears trust and secrets', () => {
  for (const cloud of [trusted, pending2]) {
    const result = refreshBindings([{ ...local, cloud }, otherPC], [replacement, d4]);
    expectList(result, [changed, otherPC], []);
  }
});

behavior('one mismatching duplicate wins in any position, even between matching rows', () => {
  for (const rows of [[d2, replacement], [replacement, d2], [d2, replacement, d2]]) {
    expectList(refreshBindings([both], rows), [changed], []);
  }
});

behavior('the key change sticks through a matching list and direct scan until a new cloud claim', () => {
  const flagged = refreshBindings([both], [replacement]).computers;
  const listed = refreshBindings(flagged, [d2]);
  expectList(listed, [changed], []);
  const paired = addDirect(listed.computers, input(lan));
  expectComputers(paired, [changed]);
  expectComputers(claimCloud(paired, d2, second), [{ ...local, cloud: pending2 }]);
});

behavior('detaching direct leaves the authorized cloud alone until the last channel goes', () => {
  const remaining = detachChannel([otherPC, both], desk.id, 'direct');
  expectComputers(remaining, [otherPC, { ...both, direct: null }]);
  const removed = detachChannel(remaining, desk.id, 'cloud');
  expectComputers(removed, [otherPC]);
  expectList(refreshBindings(removed, [d1, d4]), [otherPC], [d1]);
});

behavior('detaching cloud forgets its cleanup list, including after a later claim', () => {
  const remaining = detachChannel([otherPC, both], desk.id, 'cloud');
  expectComputers(remaining, [otherPC, local]);
  expectList(refreshBindings(remaining, [d1, d4]), [otherPC, local], [d1]);
  const again = claimCloud(remaining, d2, fresh);
  expectComputers(again, [otherPC, { ...local, cloud: { ...pending2, superseded: [], bindSecret: fresh } }]);
  const removed = detachChannel(remaining, desk.id, 'direct');
  expectComputers(removed, [otherPC]);
  expectList(refreshBindings(removed, [d1, d4]), [otherPC], [d1]);
});
