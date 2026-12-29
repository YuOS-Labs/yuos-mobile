import { create } from 'zustand';
import { computerOwner, isStableComputerId } from '../lib/computerScope';
import { forgetKey, loadKeys, saveKey, type PhoneKey } from '../services/approvalKeys';
import * as Haptics from 'expo-haptics';
import { randomUUID } from 'expo-crypto';
import { sha256 } from '@noble/hashes/sha2.js';
import approvalKey, { type UnlockMethod } from '../modules/approval-key';
import * as api from '../services/api';
import type { AgentPermission, ApprovalReview, SignedChoice } from '../services/api';
import { useAuthStore } from './authStore';
import { useToastStore } from './toastStore';

export type { PhoneKey } from '../services/approvalKeys';

interface ApprovalsState {
  reviews: ApprovalReview[];
  /** What only the computer can decide. */
  computerOnly: string[];
  /** This phone's key on the current computer; undefined until known. */
  phone: PhoneKey | null | undefined;
  enrollment: { key: PhoneKey; code: string; expiresAt: number; ended: boolean; send: typeof api.request } | null;
  /** Review being decided. */
  busy: string | null;

  reset: () => void;
  refresh: () => Promise<void>;
  loadPhone: () => Promise<PhoneKey | null>;
  deny: (review: ApprovalReview | AgentPermission) => Promise<void>;
  allow: (review: ApprovalReview | AgentPermission, choice: SignedChoice) => Promise<void>;
  enroll: () => Promise<void>;
  pollEnrollment: () => Promise<void>;
  cancelEnrollment: () => Promise<void>;
  turnOff: () => Promise<void>;
}

function publicPoint(text: string) {
  if (!/^[A-Za-z0-9_-]{86}[AEIMQUYcgkosw048]$/.test(text)) throw new Error('Invalid public key');
  const bytes = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='), (c) => c.charCodeAt(0));
  if (bytes.length !== 65 || bytes[0] !== 4) throw new Error('Invalid public key');
  return bytes;
}

function matchCode(id: string, point: Uint8Array, method: UnlockMethod, name: string): string {
  const hash = sha256.create();
  const utf8 = new TextEncoder();
  for (const field of ['yuos-phone-enrollment-code-v2', id, point, method, name]) {
    const bytes = typeof field === 'string' ? utf8.encode(field) : field;
    const length = new Uint8Array(4);
    new DataView(length.buffer).setUint32(0, bytes.length, false);
    hash.update(length).update(bytes);
  }
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...hash.digest().subarray(0, 10)]
    .map((byte) => byte.toString(2).padStart(8, '0'))
    .join('');
  const code = bits.match(/.{5}/g)!.map((five) => alphabet[parseInt(five, 2)]).join('');
  return code.match(/.{4}/g)!.join('-');
}

function decodeStatement(text: string): Record<string, unknown> {
  const bytes = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

const computerId = () => useAuthStore.getState().computer?.id;
function approvalOwner() {
  const computer = useAuthStore.getState().computer;
  return computer && computerOwner(computer.id, computer.kind);
}
const toast = (message: string, type: 'success' | 'error' = 'error') =>
  useToastStore.getState().show(message, type);

function report(error: any) {
  if (error?.status === 404) toast('Update Yu OS on your computer to approve from this phone.');
  else toast(error?.message ?? 'Something went wrong');
}

export const useApprovalsStore = create<ApprovalsState>((set, get) => {
  let starting: string | null = null;
  // SecureStore updates replace the entire list. Finish removing an old key before saving a retry.
  let keyWrites = Promise.resolve();
  const writeKey = (write: () => Promise<void>) => {
    const result = keyWrites.then(write);
    keyWrites = result.catch(() => {});
    return result;
  };
  const discard = (key: PhoneKey) => writeKey(() => forgetKey(key)).catch(report);

  /** Runs a decision, then shows what is still waiting. */
  const decide = async (review: ApprovalReview | AgentPermission, run: () => Promise<boolean>) => {
    set({ busy: review.id });
    try {
      if (await run()) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        set((s) => ({ reviews: s.reviews.filter((r) => r.id !== review.id) }));
      }
    } catch (error: any) {
      if (error?.status === 409) toast('This request changed. Check it again.');
      else report(error);
    } finally {
      set({ busy: null });
      get().refresh();
    }
  };

  return {
    reviews: [],
    computerOnly: [],
    phone: undefined,
    enrollment: null,
    busy: null,

    reset: () => {
      void get().cancelEnrollment();
      set({ reviews: [], computerOnly: [], phone: undefined, busy: null });
    },

    refresh: async () => {
      const computer = computerId();
      if (!computer) return;
      const pending = await api.listApprovals().catch(() => null);
      if (!pending || computerId() !== computer) return;
      set({
        reviews: pending.reviews.filter((r) => !r.requires_administrator),
        computerOnly: [
          ...pending.reviews.filter((r) => r.requires_administrator).map((r) => r.label),
          ...pending.app_reviews.map((r) => r.label),
          ...pending.system_reviews.map(() => 'System change'),
        ],
      });
      if (get().phone === undefined && get().reviews.length) await get().loadPhone().catch(() => {});
    },

    loadPhone: async () => {
      const owner = approvalOwner();
      // Only legacy computers may match a pre-ownership key by phone id alone.
      const allowUnscoped = owner && !isStableComputerId(owner);
      const [{ phones }, keys] = await Promise.all([api.getPhoneApprovals(), loadKeys()]);
      const phone = keys.find((k) =>
        (k.owner === owner || (allowUnscoped && k.owner === undefined)) && phones.some((p) => p.id === k.id)) ?? null;
      if (approvalOwner() === owner) set({ phone });
      return phone;
    },

    deny: (review) => decide(review, async () => {
      await ('session' in review ? api.declineAgent(review) : api.denyApproval(review));
      return true;
    }),

    allow: (review, choice) => decide(review, async () => {
      const activation = useAuthStore.getState().activation;
      const phone = await get().loadPhone();
      if (activation !== useAuthStore.getState().activation || !approvalOwner()) return false;
      if (!phone) {
        await get().enroll();
        return false;
      }
      const { challenge, statement } = await ('session' in review
        ? api.challengeAgent(review, phone.id)
        : api.challengeApproval(review, choice, phone.id));
      const signed = decodeStatement(statement);
      const { id, label } = review;
      const shown = 'session' in review
        ? { id, label, choice, session: review.session }
        : { id, label, choice, revision: review.revision, target: review.target, risk: review.risk };
      if (Object.entries(shown).some(([field, value]) => signed[field] !== value)) {
        toast('This request changed. Check it again.');
        return false;
      }
      try {
        await api.signApproval(challenge, await approvalKey!.sign(phone.tag, phone.method, statement, review.label));
        return true;
      } catch (error: any) {
        if (error?.code === 'CANCELLED') return false;
        if (error?.code !== 'KEY_INVALID') throw error;
        await get().turnOff();
        toast('Your phone’s unlock changed. Set up approvals again.');
        return false;
      }
    }),

    enroll: async () => {
      const owner = approvalOwner();
      const { computer, activation } = useAuthStore.getState();
      const method = approvalKey?.method();
      const waiting = get().enrollment;
      if (!owner || !computer || !approvalKey || !method || starting || (waiting && !waiting.ended)) return;
      const tag = `yu.approval.${randomUUID()}`;
      starting = tag;
      const current = () => starting === tag && approvalOwner() === owner && useAuthStore.getState().activation === activation;
      let created = false;
      try {
        const route = api.requestsForCurrentComputer();
        if (route.computer !== owner) return;
        const version = computer.features?.enrollment_code ?? (await api.getMeta(route.request)).features?.enrollment_code;
        if (!current()) return;
        if (version !== 2) return toast('Update Yu OS on your computer to set up approvals.');
        const name = approvalKey.deviceName().trim();
        if (!name || new TextEncoder().encode(name).length > 128) {
          return toast('Use a phone name between 1 and 128 UTF-8 bytes.');
        }
        created = true;
        const publicKey = await approvalKey.createKey(tag, method);
        if (!current()) return;
        const point = publicPoint(publicKey);
        const { id, expires_at } = await api.enrollPhone({
          name, public_key: publicKey, method, code_version: 2,
        }, route.request);
        if (typeof id !== 'string' || !/^ph-[0-9a-fA-F]{32}$/.test(id) ||
            !Number.isSafeInteger(expires_at) || expires_at <= Date.now() / 1000) {
          throw new Error('Invalid enrollment response');
        }
        const key = { id, tag, method, owner };
        const code = matchCode(id, point, method, name);
        if (current()) {
          await writeKey(() => saveKey(key));
          created = false;
          if (current()) {
            set({ enrollment: { key, code, expiresAt: expires_at, ended: false, send: route.request } });
            return;
          }
          await discard(key);
        }
        await api.removePhone(id, route.request).catch(() => {});
      } catch (error: any) {
        if (!current()) return;
        if (error?.errorCode === 'version_mismatch') toast('Update Yu on your phone to set up approvals.');
        else toast('Could not set up approvals. Try again.');
      } finally {
        if (starting === tag) starting = null;
        if (created) await approvalKey.deleteKey(tag);
      }
    },

    pollEnrollment: async () => {
      const waiting = get().enrollment;
      if (!waiting || waiting.ended || waiting.key.owner !== approvalOwner()) return;
      const status = await api.getPhoneApprovals(waiting.send).catch(() => null);
      if (get().enrollment !== waiting || waiting.key.owner !== approvalOwner()) return;
      if (status?.phones.some((p) => p.id === waiting.key.id)) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        set({ enrollment: null, phone: waiting.key });
        toast('This phone can now approve requests', 'success');
      } else if (status?.enrollment?.id !== waiting.key.id || status.enrollment.status !== 'pending' ||
                 Date.now() / 1000 >= waiting.expiresAt) {
        set({ enrollment: { ...waiting, ended: true } });
        await discard(waiting.key);
      }
    },

    cancelEnrollment: async () => {
      starting = null;
      const waiting = get().enrollment;
      set({ enrollment: null });
      if (!waiting || waiting.ended) return;
      await Promise.all([
        discard(waiting.key),
        api.removePhone(waiting.key.id, waiting.send).catch(() => {}),
      ]);
    },

    turnOff: async () => {
      const phone = get().phone;
      if (!phone) return;
      await api.removePhone(phone.id);
      await writeKey(() => forgetKey(phone));
      set({ phone: null });
    },
  };
});

/** How this phone would approve, or null when it has no lock. */
export function unlockMethod(): UnlockMethod | null {
  return approvalKey?.method() ?? null;
}
