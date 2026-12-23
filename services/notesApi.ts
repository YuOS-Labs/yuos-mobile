/**
 * Notes API — folders and notes from the Notes app on the paired computer.
 */
import { appCall } from './api';

export const NOTES_APP = 'yuos-notes';

export interface NoteSummary {
  id: string;
  /** '' is the default Notes folder. */
  folder: string;
  title: string;
  snippet: string;
  /** The first image in the note. */
  image: string | null;
  pinned: boolean;
  updated: string;
  deleted: string | null;
  /** Counts changes to the text. */
  revision: number;
}

export interface Note extends NoteSummary {
  content: string;
}

export interface NoteFolder {
  id: string;
  name: string;
}

/** A Workspace of the computer and the ids of the notes in it. */
export interface NoteWorkspace {
  id: string;
  name: string;
  notes: string[];
}

export interface NoteLibrary {
  version: number;
  folders: NoteFolder[];
  notes: NoteSummary[];
}

const call = <T>(tool: string, args: Record<string, unknown> = {}) => appCall<T>(NOTES_APP, `${NOTES_APP}.${tool}`, args);

export const listNotes = (version: number) => call<NoteLibrary | { unchanged: true }>('list', { version });

export const readNote = (id: string) => call<{ note: Note }>('read', { id });

export const searchNotes = (query: string) => call<{ notes: NoteSummary[] }>('search', { query });

export const createNote = (folder: string) => call<{ note: Note }>('create', { folder });

/** With `revision`, text changed on the computer since is kept and this one is returned as a new note. */
export const updateNote = (
  id: string,
  changes: { content?: string; revision?: number; folder?: string; pinned?: boolean },
) => call<{ note: Note; conflict?: true }>('update', { id, ...changes });

export const deleteNote = (id: string, permanent: boolean) => call('delete', { id, permanent });

export const restoreNote = (id: string) => call<{ note: Note }>('restore', { id });

export const saveFolder = (name: string, id = '') => call<{ folder: NoteFolder }>('folder_save', { name, id });

export const deleteFolder = (id: string) => call('folder_delete', { id });

export const addNoteImage = (picture: { data: string; thumb: string }) => call<{ id: string }>('image_add', picture);

const images = new Map<string, Promise<string>>();

/** A note's image as a data URL. */
export function noteImage(id: string, thumb = false): Promise<string> {
  const key = `${id}:${thumb}`;
  let image = images.get(key);
  if (!image) {
    image = call<{ data: string }>('image', { id, thumb }).then(({ data }) => `data:image/jpeg;base64,${data}`);
    image.catch(() => images.delete(key));
    images.set(key, image);
  }
  return image;
}

export const listNoteWorkspaces = () => call<{ workspaces: NoteWorkspace[] }>('workspaces');

export const createNoteWorkspace = (name: string) => call<{ workspace: NoteWorkspace }>('workspace_create', { name });

export const setNoteWorkspace = (id: string, workspace: string, linked: boolean) =>
  call<{ workspace: NoteWorkspace }>('workspace_set', { id, workspace, linked });
