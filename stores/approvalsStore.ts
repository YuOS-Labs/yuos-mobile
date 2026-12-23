import { create } from 'zustand';
import * as SecureStore from 'expo-secure-store';
import * as Haptics from 'expo-haptics';
import { randomUUID } from 'expo-crypto';
import { sha256 } from '@noble/hashes/sha2.js';
import approvalKey, { type UnlockMethod } from '../modules/approval-key';
import * as api from '../services/api';
import type { AgentPermission, ApprovalReview, SignedChoice } from '../services/api';
import { useAuthStore } from './authStore';
import { useToastStore } from './toastStore';

/** Approval keys this phone holds, one for each computer that accepted it. */
const KEYS = 'approval_keys';

export interface PhoneKey {
  id: string;
  tag: string;
  method: UnlockMethod;
}

interface ApprovalsState {
  reviews: ApprovalReview[];
  /** What only the computer can decide. */
  computerOnly: string[];
  /** This phone's key on the current computer; undefined until known. */
  phone: PhoneKey | null | undefined;
  enrollment: { key: PhoneKey; code: string; ended: boolean } | null;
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

async function loadKeys(): Promise<PhoneKey[]> {
  return JSON.parse((await SecureStore.getItemAsync(KEYS)) ?? '[]');
}

async function forgetKey(key: PhoneKey) {
  await approvalKey?.deleteKey(key.tag);
  await SecureStore.setItemAsync(KEYS, JSON.stringify((await loadKeys()).filter((k) => k.id !== key.id)));
}

/** The code the computer shows for this public key. */
function matchCode(publicKey: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...sha256(new TextEncoder().encode(publicKey)).subarray(0, 5)]
    .map((byte) => byte.toString(2).padStart(8, '0'))
    .join('');
  const code = bits.match(/.{5}/g)!.map((five) => alphabet[parseInt(five, 2)]).join('');
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

function decodeStatement(text: string): Record<string, unknown> {
  const bytes = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

const computerId = () => useAuthStore.getState().computer?.id;
const toast = (message: string, type: 'success' | 'error' = 'error') =>
  useToastStore.getState().show(message, type);

function report(error: any) {
  if (error?.status === 404) toast('Update Yu OS on your computer to approve from this phone.');
  else toast(error?.message ?? 'Something went wrong');
}

export const useApprovalsStore = create<ApprovalsState>((set, get) => {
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

    reset: () => set({ reviews: [], computerOnly: [], phone: undefined, enrollment: null, busy: null }),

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
      const computer = computerId();
      const [{ phones }, keys] = await Promise.all([api.getPhoneApprovals(), loadKeys()]);
      const phone = keys.find((k) => phones.some((p) => p.id === k.id)) ?? null;
      if (computerId() === computer) set({ phone });
      return phone;
    },

    deny: (review) => decide(review, async () => {
      await ('session' in review ? api.declineAgent(review) : api.denyApproval(review));
      return true;
    }),

    allow: (review, choice) => decide(review, async () => {
      const phone = await get().loadPhone();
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
      const method = approvalKey?.method();
      if (!approvalKey || !method) return;
      const tag = `yu.approval.${randomUUID()}`;
      try {
        const publicKey = await approvalKey.createKey(tag, method);
        const { id } = await api.enrollPhone({ name: approvalKey.deviceName(), public_key: publicKey, method });
        const key = { id, tag, method };
        await SecureStore.setItemAsync(KEYS, JSON.stringify([...(await loadKeys()), key]));
        set({ enrollment: { key, code: matchCode(publicKey), ended: false } });
      } catch (error) {
        await approvalKey.deleteKey(tag);
        report(error);
      }
    },

    pollEnrollment: async () => {
      const waiting = get().enrollment;
      if (!waiting || waiting.ended) return;
      const status = await api.getPhoneApprovals().catch(() => null);
      if (!status || get().enrollment !== waiting) return;
      if (status.phones.some((p) => p.id === waiting.key.id)) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        set({ enrollment: null, phone: waiting.key });
        toast('This phone can now approve requests', 'success');
      } else if (status.enrollment?.id !== waiting.key.id || status.enrollment.status !== 'pending') {
        set({ enrollment: { ...waiting, ended: true } });
        await forgetKey(waiting.key);
      }
    },

    cancelEnrollment: async () => {
      const waiting = get().enrollment;
      set({ enrollment: null });
      if (!waiting || waiting.ended) return;
      await api.removePhone(waiting.key.id).catch(() => {});
      await forgetKey(waiting.key);
    },

    turnOff: async () => {
      const phone = get().phone;
      if (!phone) return;
      await api.removePhone(phone.id);
      await forgetKey(phone);
      set({ phone: null });
    },
  };
});

/** How this phone would approve, or null when it has no lock. */
export function unlockMethod(): UnlockMethod | null {
  return approvalKey?.method() ?? null;
}
