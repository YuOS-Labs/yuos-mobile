import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

/** Addresses the computer is reached at without the cloud. */
export interface DirectChannel {
  /** Addresses on the local network, `ip:port`. */
  addresses: string[];
  /** The https:// address entered by hand. */
  server: string | null;
}

export interface CloudChannel {
  /** The id from this phone's latest claim. Only another claim can change it. */
  device_id: string;
  /** Ids this phone claimed earlier for the same computer, to be deleted after a handshake. */
  superseded: string[];
  online: boolean;
  scanned: true;
  /** This phone completed the encrypted handshake with the computer. */
  authorized: boolean;
  /** One-time secret from the scanned code, kept until the first handshake. */
  bindSecret?: string;
  /** The server listed a different key from the scanned one. */
  keyChanged?: boolean;
}

/** One computer, identified by its public key, with every way this phone is paired with it. */
export interface Binding {
  id: string;
  name: string;
  pc_public_key: string;
  direct: DirectChannel | null;
  cloud: CloudChannel | null;
}

/** An entry of the cloud's device list. Its key is never adopted from a list, only from a scan. */
export interface Device {
  id: string;
  name: string;
  pc_public_key: string;
  online: boolean;
}

// As in pairingClaim, 32 bytes leave two unused bits in the last base64url character.
const keyPattern = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

/** `pc:` and the first 32 hex characters of the SHA-256 of the raw key. */
export function computerId(pcPublicKey: string): string {
  if (!keyPattern.test(pcPublicKey)) throw new Error('The computer key is invalid.');
  const raw = atob(pcPublicKey.replace(/-/g, '+').replace(/_/g, '/') + '=');
  const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
  return `pc:${bytesToHex(sha256(bytes)).slice(0, 32)}`;
}

/** Replaces the computer's record in place, or adds it. */
function put(current: Binding[], binding: Binding): Binding[] {
  return current.some((b) => b.id === binding.id)
    ? current.map((b) => (b.id === binding.id ? binding : b))
    : [...current, binding];
}

/** A record without any channel is removed. */
function paired(computers: Binding[]): Binding[] {
  return computers.filter((b) => b.direct || b.cloud);
}

/** Saves a direct pairing whose handshake succeeded. An address it does not supply is kept. */
export function addDirect(
  current: Binding[],
  input: { pc_public_key: string; name: string; addresses: string[]; server: string | null },
): Binding[] {
  const id = computerId(input.pc_public_key);
  const old = current.find((b) => b.id === id);
  return put(current, {
    id,
    // While there is a cloud channel, the name comes from there.
    name: old?.cloud ? old.name : input.name,
    pc_public_key: input.pc_public_key,
    direct: {
      addresses: [...(input.addresses.length > 0 ? input.addresses : old?.direct?.addresses ?? [])],
      server: input.server ?? old?.direct?.server ?? null,
    },
    cloud: old?.cloud ?? null,
  });
}

/**
 * Saves a successful cloud claim. `device` carries the key from the scanned code.
 * The claim still needs a handshake, even if this id was authorized before.
 */
export function claimCloud(current: Binding[], device: Device, secret: string): Binding[] {
  const id = computerId(device.pc_public_key);
  const old = current.find((b) => b.id === id);
  const replaced = old?.cloud ? [...old.cloud.superseded, old.cloud.device_id] : [];

  // The id now belongs to this computer alone. Left in another record's `superseded`,
  // it would be deleted from the cloud by that computer's cleanup.
  const others = current.map((b): Binding => {
    if (b.id === id || !b.cloud) return b;
    if (b.cloud.device_id === device.id) return { ...b, cloud: null };
    return { ...b, cloud: { ...b.cloud, superseded: b.cloud.superseded.filter((d) => d !== device.id) } };
  });

  return paired(put(others, {
    id,
    name: device.name,
    pc_public_key: device.pc_public_key,
    direct: old?.direct ?? null,
    cloud: {
      device_id: device.id,
      superseded: [...new Set(replaced)].filter((d) => d !== device.id),
      online: device.online,
      scanned: true,
      authorized: false,
      bindSecret: secret,
    },
  }));
}

/**
 * Applies the cloud's device list. Each computer only follows its current id.
 * `protectedIds` are the `pc:` ids claimed after the list was requested; they stay as they are.
 * `other` has the listed devices that are no computer's current id. They are for display only.
 */
export function refreshBindings(
  current: Binding[],
  devices: Device[],
  protectedIds: ReadonlySet<string> = new Set(),
): { computers: Binding[]; other: Device[] } {
  const computers = current.map((b): Binding => {
    if (!b.cloud || protectedIds.has(b.id)) return b;
    const { device_id, superseded } = b.cloud;
    const listed = devices.filter((d) => d.id === device_id);
    const latest = listed.at(-1);
    if (!latest) return { ...b, cloud: null };

    const { name, online } = latest;
    // One mismatching entry wins over any matching duplicates, and only a new claim clears the mark.
    if (b.cloud.keyChanged || listed.some((d) => d.pc_public_key !== b.pc_public_key)) {
      return { ...b, name, cloud: { device_id, superseded, online, scanned: true, authorized: false, keyChanged: true } };
    }
    return { ...b, name, cloud: { ...b.cloud, online } };
  });

  const currentIds = new Set(current.map((b) => b.cloud?.device_id));
  const other = new Map(devices.filter((d) => !currentIds.has(d.id)).map((d) => [d.id, d]));
  return { computers: paired(computers), other: [...other.values()] };
}

/** Forgets one channel; for `cloud` that includes the ids still to be cleaned up. */
export function detachChannel(current: Binding[], pcId: string, via: 'direct' | 'cloud'): Binding[] {
  return paired(current.map((b) => (b.id === pcId ? { ...b, [via]: null } : b)));
}
