/** What can be done with a note: pin, move, choose its Workspaces, delete or recover. */
import { useState } from 'react';
import { Alert, Platform } from 'react-native';
import { Hairline } from '../ui/quiet';
import { createNoteWorkspace, deleteNote, restoreNote, type NoteSummary } from '../../services/notesApi';
import { useNoteStore } from '../../stores/noteStore';
import { useToastStore } from '../../stores/toastStore';
import { Sheet, SheetField, SheetRow, useKept } from '../ui/Sheet';

export type NotePanel = 'actions' | 'folder' | 'workspace';

function confirmDelete(run: () => void) {
  const question = 'This note will be deleted permanently.';
  if (Platform.OS === 'web') {
    if (window.confirm(question)) run();
    return;
  }
  Alert.alert(question, undefined, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: run },
  ]);
}

export function NoteSheet({
  note: current,
  initial = 'actions',
  onClose,
  onDeleted,
}: {
  /** The sheet is open while there is a note. */
  note: NoteSummary | null;
  initial?: NotePanel;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const [chosen, setChosen] = useState<NotePanel | null>(null);
  const folders = useNoteStore((s) => s.folders);
  const workspaces = useNoteStore((s) => s.workspaces);
  const change = useNoteStore((s) => s.change);
  const link = useNoteStore((s) => s.link);
  const refresh = useNoteStore((s) => s.refresh);
  const showToast = useToastStore((s) => s.show);
  const note = useKept(current);
  const first = useKept(current && initial);
  if (!note) return null;

  const panel = chosen ?? first;
  const run = (work: Promise<unknown>) => {
    work.catch((e) => showToast(e instanceof Error ? e.message : String(e), 'error'));
  };
  const finish = (work: Promise<unknown>) => {
    onClose();
    run(work);
  };
  const remove = () => finish(deleteNote(note.id, !!note.deleted).then(() => {
    onDeleted?.();
    return refresh();
  }));

  return (
    <Sheet open={!!current} onClose={onClose} onGone={() => setChosen(null)}>
      {panel === 'actions' && !!note.deleted && (
        <>
          <SheetRow icon="undo" label="Recover" onPress={() => finish(restoreNote(note.id).then(refresh))} />
          <SheetRow icon="delete" label="Delete Permanently" destructive onPress={() => confirmDelete(remove)} />
        </>
      )}
      {panel === 'actions' && !note.deleted && (
        <>
          <SheetRow
            icon="push_pin"
            label={note.pinned ? 'Unpin' : 'Pin'}
            onPress={() => finish(change(note.id, { pinned: !note.pinned }))}
          />
          <SheetRow icon="stacks" label="Workspace" onPress={() => setChosen('workspace')} />
          {folders.length > 0 && <SheetRow icon="folder" label="Move to" onPress={() => setChosen('folder')} />}
          <SheetRow icon="delete" label="Delete" destructive onPress={remove} />
        </>
      )}
      {panel === 'folder' && [{ id: '', name: 'Notes' }, ...folders].map((folder) => (
        <SheetRow
          key={folder.id}
          icon="folder"
          label={folder.name}
          selected={note.folder === folder.id}
          onPress={() => finish(change(note.id, { folder: folder.id }))}
        />
      ))}
      {panel === 'workspace' && (
        <>
          {workspaces.map((workspace) => {
            const linked = workspace.notes.includes(note.id);
            return (
              <SheetRow
                key={workspace.id}
                icon="stacks"
                label={workspace.name}
                selected={linked}
                onPress={() => run(link(note.id, workspace.id, !linked))}
              />
            );
          })}
          {workspaces.length > 0 && <Hairline />}
          <SheetField
            icon="add"
            placeholder="New Workspace"
            onSubmit={(name) => run(createNoteWorkspace(name).then(({ workspace }) => link(note.id, workspace.id, true)))}
          />
        </>
      )}
    </Sheet>
  );
}
