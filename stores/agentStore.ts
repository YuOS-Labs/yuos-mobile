/**
 * agentStore — the coding agents installed on the computer, the one a new
 * chat will use, and the agent chat that is open.
 */
import { create } from 'zustand';
import { listAgents, type AgentPermission, type AgentSession, type ExternalAgent } from '../services/api';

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
