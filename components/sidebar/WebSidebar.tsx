import { ChevronsLeft } from '../ui/symbols';
import { QuickPrompts } from './QuickPrompts';
import { useSettingsStore } from '../../stores/settingsStore';

const YU_LOGO_SRC = (require('../../assets/favicon.png') as { uri: string }).uri;

/** Dispatch a custom event to insert prompt text into the chat input. */
export function emitInsertPrompt(text: string) {
  window.dispatchEvent(new CustomEvent('yu:insert-prompt', { detail: text }));
}

interface WebSidebarProps {
  onToggle: () => void;
}

export function WebSidebar({ onToggle }: WebSidebarProps) {
  const handleInsertPrompt = (text: string) => {
    emitInsertPrompt(text);
  };


  const openSettings = () => {
    useSettingsStore.getState().openSettingsModal();
  };

  return (
    <aside className="flex flex-col w-sidebar-expanded h-full bg-surface-raised dark:bg-dark-surface-raised border-r border-border dark:border-dark-border flex-shrink-0">
      {/* Header */}
      <header className="flex items-center justify-end h-12 px-3 border-b border-border-subtle dark:border-dark-border-subtle flex-shrink-0">
        <div className="flex items-center gap-1.5">
          {/* User avatar — opens settings */}
          <button
            onClick={openSettings}
            className="w-7 h-7 rounded-full bg-primary-100 dark:bg-dark-primary-100 flex items-center justify-center flex-shrink-0 hover:ring-2 hover:ring-primary-500/20 transition-shadow overflow-hidden"
            aria-label="Open settings"
            title="Settings"
          >
            <img src={YU_LOGO_SRC} alt="" className="w-full h-full object-cover" />
          </button>

          {/* Collapse button */}
          <button
            onClick={onToggle}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-ink-muted dark:text-dark-ink-muted hover:bg-surface-muted dark:hover:bg-dark-surface-muted hover:text-ink-secondary dark:hover:text-dark-ink-secondary transition-colors"
            aria-label="Close sidebar (⌘\)"
            title="Close sidebar (⌘\)"
          >
            <ChevronsLeft size={18} />
          </button>
        </div>
      </header>

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto sidebar-scroll">
        <QuickPrompts onPromptClick={handleInsertPrompt} />

        <div className="h-4" />
      </div>
    </aside>
  );
}
