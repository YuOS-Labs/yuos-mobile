import { Menu } from '../ui/symbols';

interface SidebarToggleProps {
  onToggle: () => void;
}

export function SidebarToggle({ onToggle }: SidebarToggleProps) {
  return (
    <button
      onClick={onToggle}
      className="fixed top-3 left-3 z-40 w-10 h-10 flex items-center justify-center bg-surface-raised dark:bg-dark-surface-raised border border-border dark:border-dark-border rounded-lg shadow-sm hover:bg-surface-muted dark:hover:bg-dark-surface-muted hover:shadow-md transition-all"
      aria-label="Open sidebar"
      style={{ animation: 'sidebar-toggle-in 150ms ease-out' }}
    >
      <Menu size={20} className="text-ink-secondary dark:text-dark-ink-secondary" />
    </button>
  );
}
