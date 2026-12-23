/** Messages between the note screen and the editor page (yuos-app: products/notes/editor/src/phone.js). */

export type EditorCommand =
  | 'title' | 'heading' | 'subheading' | 'body' | 'mono' | 'quote'
  | 'bullet' | 'ordered' | 'check' | 'indent' | 'outdent'
  | 'bold' | 'italic' | 'underline' | 'strike'
  | 'table' | 'rowAdd' | 'columnAdd' | 'rowDelete' | 'columnDelete' | 'tableDelete'
  | 'undo' | 'redo';

export interface EditorState {
  block: 'title' | 'heading' | 'subheading' | 'body' | 'mono' | 'quote';
  list: 'bullet' | 'ordered' | 'check' | null;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  table: boolean;
  undo: boolean;
  redo: boolean;
}

export type EditorEvent =
  | { type: 'ready' }
  | { type: 'change'; value: string }
  | { type: 'state'; value: EditorState }
  | { type: 'focus'; value: boolean }
  | { type: 'link'; value: string }
  | { type: 'fail'; value: string }
  | { type: 'loadImage'; id: number; value: string }
  | { type: 'saveImage'; id: number; value: { data: string; thumb: string } };

export type EditorMessage =
  | { type: 'set'; value: string; keep?: boolean; readOnly?: boolean; focus?: boolean }
  | { type: 'theme'; value: 'light' | 'dark' }
  | { type: 'exec'; name: EditorCommand }
  | { type: 'image'; value: string }
  | { type: 'blur' }
  | { type: 'answer'; id: number; value?: string; error?: string };

export interface EditorHandle {
  send: (message: EditorMessage) => void;
}
