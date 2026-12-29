import { create } from 'zustand';
import { computerOwner, isStableComputerId } from '../lib/computerScope';
import { forgetKey, loadKeys, saveKey, type PhoneKey } from '../services/approvalKeys';
import * as Haptics from 'expo-haptics';
import { randomUUID } from 'expo-crypto';
import { sha256 } from '@noble/hashes/sha2.js';
import approvalKey, { type UnlockMethod } from '../modules/approval-key';
import {
  approvalText, COMPUTER_ONLY, NOT_PENDING, reviewCard, sameCard, sameReview, statementTooEarly, TOO_LONG, verifyStatement, type Approval,
} from '../lib/approvalStatement';
import { followAgentChat } from '../services/agentChat';
import * as api from '../services/api';
import { replacePermission, useAgentStore } from './agentStore';
import type { ApprovalReview, SignedChoice } from '../services/api';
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
  busy: Approval | null;

  reset: () => void;
  refresh: () => Promise<void>;
  loadPhone: () => Promise<PhoneKey | null>;
  deny: (review: Approval) => Promise<void>;
  allow: (review: Approval, choice: SignedChoice) => Promise<void>;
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

function approvalOwner() {
  const computer = useAuthStore.getState().computer;
  return computer && computerOwner(computer.id, computer.kind);
}
const toast = (message: string, type: 'success' | 'error' = 'error') =>
  useToastStore.getState().show(message, type);

export const useApprovalsStore = create<ApprovalsState>((set, get) => {
  let starting: string | null = null;
  // SecureStore updates replace the entire list. Finish removing an old key before saving a retry.
  let keyWrites = Promise.resolve();
  const writeKey = (write: () => Promise<void>) => {
    const result = keyWrites.then(write);
    keyWrites = result.catch(() => {});
    return result;
  };
  const discard = (key: PhoneKey) => writeKey(() => forgetKey(key)).catch(() => toast('Could not remove the approval key.'));

  let refreshId = 0;
  let reconnecting = false;
  let reviewChecks = new Map<string, { revision: string; task: string | null; read: Promise<boolean | null> }>();
  type Decision = { card: Approval; stage: 'allow' | 'deny' | 'submit' };
  let deciding: Decision | null = null;
  const unconfirmed = new Set<string>();
  const shown = (card: Approval) => 'session' in card
    ? useAgentStore.getState().session?.id === card.session && useAgentStore.getState().permissions.some((p) => sameCard(p, card))
    : get().reviews.includes(card);

  /** Remove this card, or leave it available for denial. Invalidate older polls as well. */
  const finish = (card: Approval, unavailable?: string) => {
    if ('session' in card) {
      replacePermission(card, unavailable ? { ...card, instance: Symbol(), unavailable, choices: [] } : undefined);
    } else {
      refreshId++;
      unconfirmed.delete(card.id);
      if (!unavailable) reviewChecks.delete(card.id);
      set((s) => ({ reviews: unavailable
        ? s.reviews.map((r) => r === card ? { ...r, unavailable, choices: [] } : r)
        : s.reviews.filter((r) => r !== card) }));
    }
  };

  const recheck = (card: Approval, lost: boolean) => {
    if ('session' in card) {
      const { session, permissions } = useAgentStore.getState();
      // The stream and the submission may both have disconnected, in either order.
      if (session && (shown(card) || (lost && !permissions.some((p) => p.id === card.id)))) {
        void followAgentChat(session, card.id);
      }
    } else {
      if (lost) unconfirmed.add(card.id);
      void get().refresh();
    }
  };

  const decide = async (card: Approval, choice?: SignedChoice) => {
    if (deciding && shown(deciding.card) && (choice || deciding.stage !== 'allow' || !sameCard(deciding.card, card))) return;
    const owner = approvalOwner();
    if (!owner || !shown(card)) return;
    // A denial can span a version read. An allow must come from the exact published card.
    if (choice && 'session' in card && !useAgentStore.getState().permissions.includes(card)) return;
    if (choice && (!card.choices.includes(choice) || card.unavailable)) {
      if (card.unavailable) toast(card.unavailable);
      return;
    }
    const attempt: Decision = { card, stage: choice ? 'allow' : 'deny' };
    deciding = attempt;
    const { activation } = useAuthStore.getState();
    const session = useAgentStore.getState().session;
    const active = () => deciding === attempt && activation === useAuthStore.getState().activation &&
      owner === approvalOwner() && (!('session' in card) || useAgentStore.getState().session === session);
    let checkSelection: (() => void) | undefined;
    let expires: number | null = null;
    let signingKey: string | undefined;
    set({ busy: card });
    try {
      const route = api.requestsForCurrentComputer();
      if (route.computer !== owner) return;
      checkSelection = route.checkComputer;
      // Check after each await, including a LAN token refresh just before sending.
      const check = (url?: string) => {
        route.checkComputer(url);
        if (!active() || !shown(attempt.card) || (signingKey && signingKey !== get().phone?.tag)) {
          throw new api.ComputerChangedError();
        }
        const now = Date.now() / 1000;
        if (expires !== null && (statementTooEarly(expires, now) || now >= expires)) {
          throw Object.assign(new Error(), { errorCode: 'approval_expired' });
        }
      };
      if (!choice) {
        await ('session' in card ? api.declineAgent(card, check) : api.denyApproval(card, check));
      } else {
        // A reconnect can start a new version check during unlock. Join it without another read.
        const versionReady = async () => {
          if ('session' in card) return true;
          for (;;) {
            check();
            const read = reviewChecks.get(card.id)?.read;
            const supported = await read;
            if (read === reviewChecks.get(card.id)?.read) return supported === true;
          }
        };
        const phone = await get().loadPhone();
        if (!(await versionReady())) return;
        check();
        if (!phone) return await get().enroll();
        if (!approvalKey || (choice === 'allow_session' && phone.method === 'passcode')) return;
        signingKey = phone.tag;
        const response = await ('session' in card
          ? api.challengeAgent(card, phone.id, check)
          : api.challengeApproval(card, choice, phone.id, check));
        if (!(await versionReady())) return;
        check();
        expires = verifyStatement(response, card, choice, phone.id);
        if (expires === null) return toast('Could not verify this request. Check it again.');
        check();
        let signature: string;
        try {
          signature = await approvalKey.sign(phone.tag, phone.method, response.statement, approvalText(card.label));
        } catch (error: any) {
          if (!active() || error?.code === 'CANCELLED') return;
          if (error?.code !== 'KEY_INVALID') throw error;
          if (get().phone?.tag === phone.tag) await get().turnOff();
          if (active()) toast('Your phone’s unlock changed. Set up approvals again.');
          return;
        }
        if (!(await versionReady())) return;
        check();
        attempt.stage = 'submit';
        await api.signApproval(response.challenge, signature, check);
      }
      route.checkComputer();
      if (!active() || !shown(attempt.card)) return;
      finish(attempt.card);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error: any) {
      if (!active() || error instanceof api.ComputerChangedError) return;
      try { checkSelection?.(); } catch { return; }
      if (error?.errorCode === 'approval_changed') {
        recheck(card, false);
        return toast('This request changed. Check it again.');
      }
      if (attempt.stage !== 'allow' && error?.status === undefined && !error?.errorCode) {
        recheck(card, true);
        return toast('Could not confirm the decision. Checking the request again.');
      }
      if (!shown(attempt.card)) return;
      switch (error?.errorCode) {
        case 'approval_not_pending':
          finish(attempt.card);
          return toast(NOT_PENDING);
        case 'approval_computer_only':
        case 'approval_too_long': {
          const reason = error.errorCode === 'approval_too_long' ? TOO_LONG : COMPUTER_ONLY;
          finish(attempt.card, reason);
          return toast(reason);
        }
        case 'approval_expired': return toast('This approval expired. Tap Allow again.');
        case 'version_mismatch': return toast('Update Yu on your phone to approve requests.');
        default:
          toast('Could not decide this request. Try again.');
      }
    } finally {
      if (deciding === attempt) {
        deciding = null;
        set({ busy: null });
      }
    }
  };

  return {
    reviews: [],
    computerOnly: [],
    phone: undefined,
    enrollment: null,
    busy: null,

    reset: () => {
      refreshId++;
      reconnecting = false;
      reviewChecks.clear();
      deciding = null;
      unconfirmed.clear();
      void get().cancelEnrollment();
      set({ reviews: [], computerOnly: [], phone: undefined, busy: null });
    },

    refresh: async () => {
      const owner = approvalOwner();
      if (!owner) return;
      const id = ++refreshId;
      const route = api.requestsForCurrentComputer();
      if (route.computer !== owner) return;
      const pending = await api.listApprovals(route.request).catch(() => null);
      if (id !== refreshId) return;
      if (!Array.isArray(pending?.reviews)) {
        reconnecting = true; // Keep existing checks until the list actually reconnects.
        return;
      }
      const requests = pending.reviews.filter((r) => typeof r?.id === 'string' && r.id && !r.requires_administrator && !('session' in r));
      // Reuse even an in-flight read for the same pending revision. Drop retired requests.
      const previous = reconnecting ? undefined : reviewChecks;
      reconnecting = false;
      reviewChecks = new Map();
      const byId = () => new Map(get().reviews.map((card) => [card.id, card]));
      const ordered = (cards: Map<string, ApprovalReview>) => [...reviewChecks.keys()].flatMap((key) => cards.get(key) ?? []);
      const current = byId();
      const checks = requests.map(async (r) => {
        const old = reviewChecks.get(r.id) ?? previous?.get(r.id);
        const read = old && old.revision === r.revision && old.task === r.task_id
          ? old.read : api.supportsApprovalStatements();
        const prior = current.get(r.id);
        if (prior && !sameReview(prior, r)) current.delete(r.id);
        const check = { revision: r.revision, task: r.task_id, read };
        reviewChecks.set(r.id, check);
        // Publish each result independently, only while this poll still owns that request.
        const supported = await read;
        if (reviewChecks.get(r.id) !== check || approvalOwner() !== owner) return;
        const shown = get().reviews.find((card) => card.id === r.id);
        const card = reviewCard(r, supported, shown);
        if (card === shown) return;
        // A version update may disable Allow, but a denial still belongs to this same request.
        if (shown && deciding?.stage === 'deny' && deciding.card === shown && sameReview(shown, card)) deciding.card = card;
        set({ reviews: ordered(byId().set(r.id, card)), busy: deciding?.card ?? null });
      });
      for (const waiting of unconfirmed) {
        if (!requests.some((r) => r.id === waiting)) toast(NOT_PENDING);
      }
      unconfirmed.clear();
      set({
        reviews: ordered(current),
        computerOnly: [
          ...pending.reviews.filter((r) => r?.requires_administrator && typeof r.label === 'string').map((r) => r.label),
          ...(pending.app_reviews ?? []).filter((r) => typeof r?.label === 'string').map((r) => r.label),
          ...(pending.system_reviews ?? []).map(() => 'System change'),
        ],
      });
      await Promise.all(checks);
      if (id !== refreshId || approvalOwner() !== owner) return;
      if (get().phone === undefined && get().reviews.length) await get().loadPhone().catch(() => {});
    },

    loadPhone: async () => {
      const owner = approvalOwner();
      // Only legacy computers may match a pre-ownership key by phone id alone.
      const allowUnscoped = owner && !isStableComputerId(owner);
      const { activation } = useAuthStore.getState();
      const route = api.requestsForCurrentComputer();
      if (route.computer !== owner) return null;
      const [{ phones }, keys] = await Promise.all([api.getPhoneApprovals(route.request), loadKeys()]);
      const phone = keys.find((k) =>
        (k.owner === owner || (allowUnscoped && k.owner === undefined)) && phones.some((p) => p.id === k.id)) ?? null;
      if (approvalOwner() === owner && useAuthStore.getState().activation === activation) set({ phone });
      return phone;
    },

    deny: (review) => decide(review),
    allow: async (review, choice) => {
      if (choice === 'allow_once' || choice === 'allow_session') await decide(review, choice);
    },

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
      const route = api.requestsForCurrentComputer();
      if (route.computer !== approvalOwner() || (phone.owner && phone.owner !== route.computer)) return;
      await api.removePhone(phone.id, route.request);
      await writeKey(() => forgetKey(phone));
      if (get().phone?.tag === phone.tag) set({ phone: null });
    },
  };
});

// Invalidate outstanding polls and decisions immediately, even when reselecting the same address.
useAuthStore.subscribe((now, before) => {
  if (now.activation !== before.activation || (!now.computer && before.computer)) useApprovalsStore.getState().reset();
});

/** How this phone would approve, or null when it has no lock. */
export function unlockMethod(): UnlockMethod | null {
  return approvalKey?.method() ?? null;
}
