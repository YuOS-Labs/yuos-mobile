/**
 * agentStore — the coding agents installed on the computer, the one a new
 * chat will use, and the agent chat that is open.
 */
import { create } from 'zustand';
import { listAgents, supportsApprovalStatements, type AgentPermission, type AgentSession, type ExternalAgent } from '../services/api';
import { agentPermission, approvalVersionProblem, COMPUTER_ONLY, TOO_LONG, type PermissionEvent } from '../lib/approvalStatement';

interface AgentState {
  agents: ExternalAgent[];
  /** The agent of the next new chat; null is Yu. */
  agent: ExternalAgent | null;
  /** The open agent chat; null while the open chat is with Yu. */
  session: AgentSession | null;
  /** The step the agent is on. */
  activity: string | null;
  permissions: AgentPermission[];

  refresh: () => Promise<void>;
  closeSession: () => void;
  reset: () => void;
}

const CLOSED = { session: null, activity: null, permissions: [] };

export const useAgentStore = create<AgentState>((set) => ({
  agents: [],
  agent: null,
  ...CLOSED,

  refresh: async () => {
    const agents = (await listAgents()).filter((a) => a.available);
    set((s) => ({ agents, agent: agents.find((a) => a.id === s.agent?.id) ?? null }));
  },
  closeSession: () => set(CLOSED),
  reset: () => set({ agents: [], agent: null, ...CLOSED }),
}));

/** Both stream events and decisions update the live list. A late reply only owns its original card. */
export function replacePermission(card: AgentPermission, next?: AgentPermission) {
  const { session, permissions } = useAgentStore.getState();
  if (session?.id !== card.session) return;
  const index = permissions.findIndex((p) => p.instance === card.instance);
  if (index < 0) return;
  const updated = permissions.slice();
  if (next) updated[index] = next;
  else updated.splice(index, 1);
  useAgentStore.setState({ permissions: updated });
}

export function receivePermission(session: string, event: PermissionEvent) {
  const state = useAgentStore.getState();
  if (state.session?.id !== session || typeof event?.request_id !== 'string' || !event.request_id) return;
  const card = agentPermission(session, event);
  const old = state.permissions.find((p) => p.id === card.id);
  if (old && old.operation_sha256 === card.operation_sha256 && old.operation_json === card.operation_json) {
    // An unchanged status snapshot can arrive while the user is unlocking.
    if (old.label === card.label && old.review === card.review && !!old.operation === !!card.operation &&
        old.review_reason.length === card.review_reason.length && old.review_reason.every((r, i) => r === card.review_reason[i]) &&
        old.options.length === card.options.length && old.options.every(({ id, name, kind }, i) =>
          id === card.options[i].id && name === card.options[i].name && kind === card.options[i].kind)) return;
    if (!card.unavailable && (old.unavailable === TOO_LONG || old.unavailable === COMPUTER_ONLY)) {
      card.unavailable = old.unavailable;
    }
  }
  const waiting = { ...card, choices: [] };
  if (old) replacePermission(old, waiting);
  else useAgentStore.setState({ permissions: [...state.permissions, waiting] });
  void supportsApprovalStatements().then((supported) => {
    const unavailable = approvalVersionProblem(supported);
    if (unavailable) replacePermission(waiting, { ...waiting, unavailable });
    else if (!card.unavailable) replacePermission(waiting, card);
  });
}
