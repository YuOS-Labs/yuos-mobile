/**
 * noteStore — the computer's notes, folders and the Workspaces they belong to.
 * The computer holds the only copy; `useNotesSync` keeps this one current.
 */
import { create } from 'zustand';
import {
  listNotes,
  listNoteWorkspaces,
  readNote,
  setNoteWorkspace,
  updateNote,
  type Note,
  type NoteFolder,
  type NoteSummary,
  type NoteWorkspace,
} from '../services/notesApi';

interface NoteState {
  /** 0 until the first refresh. */
  version: number;
  folders: NoteFolder[];
  notes: NoteSummary[];
  workspaces: NoteWorkspace[];
  /** Text the computer doesn't have yet, by note. */
  drafts: Record<string, string>;

  reset: () => void;
  refresh: () => Promise<void>;
  refreshWorkspaces: () => Promise<void>;
  merge: (note: NoteSummary) => void;
  /** Reads a note to edit it, with any text still waiting to be saved. */
  open: (id: string) => Promise<Note>;
  /** Whether the computer has newer text than the one last opened or saved here. */
  isStale: (note: NoteSummary) => boolean;
  /** Keeps the text until the computer has it. Resolves to a note only if it was saved as a new one. */
  save: (id: string, content: string) => Promise<Note | null>;
  change: (id: string, changes: { folder?: string; pinned?: boolean }) => Promise<void>;
  link: (id: string, workspace: string, linked: boolean) => Promise<void>;
}

const EMPTY = { version: 0, folders: [], notes: [], workspaces: [], drafts: {} };

export const useNoteStore = create<NoteState>((set, get) => {
  /** The revision each opened note's text builds on. */
  const bases = new Map<string, number>();
  // Saves run one after another, so each builds on the revision the last one made.
  let saving: Promise<unknown> = Promise.resolve();

  return {
    ...EMPTY,

    reset: () => {
      bases.clear();
      set(EMPTY);
    },

    refresh: async () => {
      const library = await listNotes(get().version);
      if (!('unchanged' in library)) set(library);
    },

    refreshWorkspaces: async () => set({ workspaces: (await listNoteWorkspaces()).workspaces }),

    merge: (note) => set((s) => ({
      notes: [note, ...s.notes.filter((n) => n.id !== note.id)]
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated.localeCompare(a.updated)),
    })),

    open: async (id) => {
      const { note } = await readNote(id);
      const draft = get().drafts[id];
      if (draft === undefined) bases.set(id, note.revision);
      get().merge(note);
      return { ...note, content: draft ?? note.content };
    },

    isStale: (note) => note.revision > (bases.get(note.id) ?? Infinity) && get().drafts[note.id] === undefined,

    save: (id, content) => {
      set((s) => ({ drafts: { ...s.drafts, [id]: content } }));
      const run = saving.then(async () => {
        const latest = get().drafts[id];
        if (latest === undefined) return null;
        const { note, conflict } = await updateNote(id, { content: latest, revision: bases.get(id) });
        bases.set(note.id, note.revision);
        set((s) => {
          const { [id]: current, ...drafts } = s.drafts;
          return { drafts: current === latest ? drafts : { ...drafts, [note.id]: current } };
        });
        get().merge(note);
        return conflict ? note : null;
      });
      saving = run.catch(() => {});
      return run;
    },

    change: async (id, changes) => get().merge((await updateNote(id, changes)).note),

    link: async (id, workspace, linked) => {
      const { workspace: updated } = await setNoteWorkspace(id, workspace, linked);
      set((s) => ({
        workspaces: [...s.workspaces.filter((w) => w.id !== updated.id), updated]
          .sort((a, b) => a.name.localeCompare(b.name)),
      }));
    },
  };
});
