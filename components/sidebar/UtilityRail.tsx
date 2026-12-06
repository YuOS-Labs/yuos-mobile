import { useState, useCallback, useEffect, useRef } from 'react';
import { useColorScheme } from 'nativewind';
import { Sun, Moon, Settings, LogOut } from '../ui/symbols';
import { useSettingsStore } from '../../stores/settingsStore';
import { useAuthStore } from '../../stores/authStore';

const YU_LOGO_SRC = (require('../../assets/favicon.png') as { uri: string }).uri;

interface UserMenuProps {
  isOpen: boolean;
  onClose: () => void;
}

function UserMenu({
  isOpen,
  onClose,
}: UserMenuProps) {
  const computer = useAuthStore((s) => s.computer);
  const disconnect = useAuthStore((s) => s.disconnect);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      ref={menuRef}
      className="absolute left-[60px] top-0 w-[220px] bg-surface-raised dark:bg-dark-surface-raised border border-border dark:border-dark-border rounded-lg shadow-lg z-50 animate-in fade-in slide-in-from-left-1 duration-150"
      role="menu"
    >
      <div className="p-3 border-b border-border dark:border-dark-border">
        <p className="text-small-medium text-ink-primary dark:text-dark-ink-primary">
          {computer?.hostname}
        </p>
        <p className="text-caption text-ink-muted dark:text-dark-ink-muted">
          {computer?.baseUrl}
        </p>
      </div>

      {/* Settings */}
      <button
        onClick={() => {
          useSettingsStore.getState().openSettingsModal();
          onClose();
        }}
        className="w-full flex items-center gap-2 px-3 h-9 text-small text-ink-secondary dark:text-dark-ink-secondary hover:bg-surface-sunken dark:hover:bg-dark-surface-sunken transition-colors"
        role="menuitem"
      >
        <Settings size={16} />
        Settings
      </button>

      <div className="border-t border-border dark:border-dark-border" />

      <button
        onClick={() => {
          onClose();
          disconnect();
        }}
        className="w-full flex items-center gap-2 px-3 h-9 text-small text-ink-secondary dark:text-dark-ink-secondary hover:text-status-error dark:hover:text-dark-status-error hover:bg-surface-sunken dark:hover:bg-dark-surface-sunken transition-colors rounded-b-lg"
        role="menuitem"
      >
        <LogOut size={16} />
        Disconnect
      </button>
    </div>
  );
}

interface RailIconButtonProps {
  icon: React.ReactNode;
  tooltip: string;
  onClick: () => void;
  isActive?: boolean;
}

function RailIconButton({
  icon,
  tooltip,
  onClick,
  isActive,
}: RailIconButtonProps) {
  const [showTooltip, setShowTooltip] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  const handleMouseEnter = () => {
    timeoutRef.current = setTimeout(() => setShowTooltip(true), 200);
  };
  const handleMouseLeave = () => {
    clearTimeout(timeoutRef.current);
    setShowTooltip(false);
  };

  return (
    <div className="relative flex justify-center">
      <button
        onClick={onClick}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className={`w-10 h-10 flex items-center justify-center rounded-md transition-colors duration-150 ${
          isActive
            ? 'bg-surface-active dark:bg-dark-surface-active text-ink-primary dark:text-dark-ink-primary'
            : 'text-ink-tertiary dark:text-dark-ink-tertiary hover:bg-surface-muted dark:hover:bg-dark-surface-muted hover:text-ink-secondary dark:hover:text-dark-ink-secondary'
        } active:scale-[0.97]`}
        aria-label={tooltip}
      >
        {icon}
      </button>
      {showTooltip && (
        <div className="absolute left-[calc(100%+8px)] top-1/2 -translate-y-1/2 px-2 py-1 bg-surface-tooltip dark:bg-dark-surface-tooltip text-ink-inverse dark:text-dark-ink-inverse text-xs rounded-md shadow-sm whitespace-nowrap z-50 pointer-events-none">
          {tooltip}
        </div>
      )}
    </div>
  );
}

export function UtilityRail() {
  const { colorScheme } = useColorScheme();
  const setColorSchemePref = useSettingsStore((s) => s.setColorScheme);
  const colorSchemePref = useSettingsStore((s) => s.colorScheme);
  const [menuOpen, setMenuOpen] = useState(false);

  const isDark = colorScheme === 'dark';

  const handleThemeToggle = useCallback(() => {
    setColorSchemePref(isDark ? 'light' : 'dark');
  }, [isDark, setColorSchemePref]);

  const handleSettings = useCallback(() => {
    useSettingsStore.getState().openSettingsModal();
  }, []);

  return (
    <nav className="flex flex-col justify-between items-center w-sidebar h-full bg-surface-sunken dark:bg-dark-surface-sunken border-r border-border dark:border-dark-border">
      {/* Top: User avatar + Logo */}
      <div className="flex flex-col items-center pt-3.5">
        {/* User avatar */}
        <div className="relative">
          <button
            onClick={() => setMenuOpen((v) => !v)}
            className="w-8 h-8 rounded-full bg-primary-100 dark:bg-dark-primary-100 flex items-center justify-center hover:ring-2 hover:ring-border dark:hover:ring-dark-border transition-all overflow-hidden"
            aria-label="Computer"
          >
            <img src={YU_LOGO_SRC} alt="" className="w-full h-full object-cover" />
          </button>
          <UserMenu isOpen={menuOpen} onClose={() => setMenuOpen(false)} />
        </div>
        {/* Divider */}
        <div className="w-6 h-px bg-border-subtle dark:bg-dark-border-subtle my-3" />
      </div>

      {/* Bottom: icons */}
      <div className="flex flex-col items-center gap-1 pb-3">
        {/* Theme toggle */}
        <RailIconButton
          icon={
            isDark ? (
              <Moon size={20} className="transition-opacity duration-200" />
            ) : (
              <Sun size={20} className="transition-opacity duration-200" />
            )
          }
          tooltip={isDark ? 'Light mode' : 'Dark mode'}
          onClick={handleThemeToggle}
        />

        {/* Settings */}
        <RailIconButton
          icon={<Settings size={20} />}
          tooltip="Settings"
          onClick={handleSettings}
        />
      </div>
    </nav>
  );
}
