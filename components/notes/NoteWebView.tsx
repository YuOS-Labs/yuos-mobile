/** The note editor page in a web view. `NoteWebView.web.tsx` shows the same page in an iframe. */
import { forwardRef, useImperativeHandle, useRef } from 'react';
import { WebView } from 'react-native-webview';
import editorPage from './editorPage';
import type { EditorEvent, EditorHandle } from './editorMessages';

export const NoteWebView = forwardRef<EditorHandle, { onEvent: (event: EditorEvent) => void }>(
  function NoteWebView({ onEvent }, ref) {
    const view = useRef<WebView>(null);
    useImperativeHandle(ref, () => ({
      send: (message) => view.current?.injectJavaScript(`receive(${JSON.stringify(message)});true`),
    }), []);
    return (
      <WebView
        ref={view}
        source={{ html: editorPage }}
        originWhitelist={['*']}
        onMessage={(event) => onEvent(JSON.parse(event.nativeEvent.data))}
        // Links go through `onEvent`; the page itself never navigates.
        onShouldStartLoadWithRequest={({ url }) => url === 'about:blank'}
        keyboardDisplayRequiresUserAction={false}
        hideKeyboardAccessoryView
        automaticallyAdjustContentInsets={false}
        overScrollMode="never"
        // Otherwise every keyboard brings back the status bar of the theme the first note was opened in.
        autoManageStatusBarEnabled={false}
        style={{ backgroundColor: 'transparent' }}
      />
    );
  },
);
