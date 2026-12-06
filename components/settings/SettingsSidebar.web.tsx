import {
  Settings,
  Bell,
  Shield,
  HelpCircle,
  LogOut,
} from '../ui/symbols';

export type SettingsSection =
  | 'general'
  | 'notifications'
  | 'privacy'
  | 'help';

const NAV_GROUPS: Array<{
  label: string;
  items: Array<{ id: SettingsSection; label: string; icon: typeof Settings }>;
}> = [
  {
    label: 'APP',
    items: [
      { id: 'general', label: 'General', icon: Settings },
      { id: 'notifications', label: 'Notifications', icon: Bell },
    ],
  },
  {
    label: 'SUPPORT',
    items: [
      { id: 'privacy', label: 'Privacy', icon: Shield },
      { id: 'help', label: 'Help', icon: HelpCircle },
    ],
  },
];

export function SettingsSidebar({
  activeSection,
  onSectionChange,
  onLogout,
}: {
  activeSection: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
  onLogout: () => void;
}) {
  return (
    <nav
      className="w-60 flex-shrink-0 flex flex-col bg-surface-sunken dark:bg-dark-surface-sunken border-r border-border-subtle dark:border-dark-border-subtle rounded-l-2xl py-4 px-3"
      role="navigation"
      aria-label="Settings"
    >
      <div className="flex-1" role="tablist" aria-orientation="vertical">
        {NAV_GROUPS.map((group, gi) => (
          <div key={group.label} className={gi > 0 ? 'mt-4' : ''}>
            <p className="px-3 mb-1 text-xs font-semibold uppercase tracking-wider text-ink-muted dark:text-dark-ink-muted">
              {group.label}
            </p>
            {group.items.map((item) => {
              const isActive = activeSection === item.id;
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  id={`tab-${item.id}`}
                  aria-selected={isActive}
                  onClick={() => onSectionChange(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-primary-100 dark:bg-dark-primary-200/15 text-primary-700 dark:text-dark-primary-600 font-semibold'
                      : 'text-ink-secondary dark:text-dark-ink-secondary hover:bg-surface-page dark:hover:bg-dark-surface-page hover:text-ink-primary dark:hover:text-dark-ink-primary'
                  }`}
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {/* Disconnect */}
      <div className="border-t border-border-subtle dark:border-dark-border-subtle pt-2 mt-2">
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-status-error hover:bg-status-error-bg dark:hover:bg-dark-status-error-bg transition-colors"
        >
          <LogOut size={16} />
          <span>Disconnect</span>
        </button>
      </div>
    </nav>
  );
}
