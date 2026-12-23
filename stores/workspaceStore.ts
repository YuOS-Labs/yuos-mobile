/**
 * workspaceStore — the computer's workspaces and chats, and which workspace
 * the open chat is in.
 */
import { create } from 'zustand';
import {
  agentChatId,
  archiveSession,
  changeWorkspace,
  listAgentSessions,
  listSessions,
  listWorkspaces,
  type SessionSummary,
  type Workspace,
} from '../services/api';
import { getChatSessionId } from '../services/tokenStorage';

interface WorkspaceState {
  workspaces: Workspace[];
  /** Newest first; null until the first refresh. */
  sessions: SessionSummary[] | null;
  /** The workspace the open chat is in, or a new chat will start in. */
  workspaceId: string | null;

  refresh: () => Promise<void>;
  save: (workspace: Workspace) => void;
  /** Archives the workspace and its chats. */
  remove: (workspace: Workspace) => Promise<void>;
}

const byName = (workspaces: Workspace[]) =>
  workspaces.filter((w) => w.state === 'active').sort((a, b) => a.name.localeCompare(b.name));

export function sessionTime(session: SessionSummary): number {
  return new Date(session.updated_at ?? session.created_at ?? 0).getTime();
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  workspaces: [],
  sessions: null,
  workspaceId: null,

  refresh: async () => {
    const [listed, stored, withAgents] = await Promise.all([
      listWorkspaces(),
      listSessions(),
      // Fails while the computer's Agent app is not running.
      listAgentSessions().catch(() => []),
    ]);
    const chatId = await getChatSessionId();
    const workspaces = byName(listed.workspaces);
    const agentChats = withAgents.map((s): SessionSummary => ({
      id: agentChatId(s.id),
      title: s.title,
      created_at: s.created_ms,
      updated_at: s.updated_ms,
      archived: s.archived,
      agent_name: s.agent_name,
    }));
    const sessions = [...stored.sessions, ...agentChats]
      .filter((s) => !s.deleted && !s.archived)
      .sort((a, b) => sessionTime(b) - sessionTime(a));
    set((state) => {
      const id = chatId ? sessions.find((s) => s.id === chatId)?.workspace_id : state.workspaceId;
      return { workspaces, sessions, workspaceId: workspaces.find((w) => w.id === id)?.id ?? null };
    });
  },

  save: (workspace) =>
    set((state) => ({
      workspaces: byName([...state.workspaces.filter((w) => w.id !== workspace.id), workspace]),
    })),

  remove: async (workspace) => {
    const chats = (get().sessions ?? []).filter((s) => s.workspace_id === workspace.id && s.manageable !== false);
    get().save((await changeWorkspace(workspace, { action: 'archive', archived: true })).workspace);
    try {
      await Promise.all(chats.map((chat) => archiveSession(chat.id)));
    } finally {
      await get().refresh();
    }
  },
}));
