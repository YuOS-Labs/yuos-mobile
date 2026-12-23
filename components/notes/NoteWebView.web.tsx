import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import editorPage from './editorPage';
import type { EditorEvent, EditorHandle } from './editorMessages';

export const NoteWebView = forwardRef<EditorHandle, { onEvent: (event: EditorEvent) => void }>(
  function NoteWebView({ onEvent }, ref) {
    const frame = useRef<HTMLIFrameElement>(null);
    const latest = useRef(onEvent);
    latest.current = onEvent;
    useImperativeHandle(ref, () => ({
      send: (message) => frame.current?.contentWindow?.postMessage(JSON.stringify(message), '*'),
    }), []);
    useEffect(() => {
      const listen = (event: MessageEvent) => {
        if (event.source === frame.current?.contentWindow) latest.current(JSON.parse(event.data));
      };
      window.addEventListener('message', listen);
      return () => window.removeEventListener('message', listen);
    }, []);
    return <iframe ref={frame} srcDoc={editorPage} title="Note" style={{ border: 0, width: '100%', height: '100%' }} />;
  },
);
