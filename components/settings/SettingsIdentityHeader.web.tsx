interface SettingsIdentityHeaderProps {
  displayName: string;
  statusLabel: string;
  isPro: boolean;
  align?: 'start' | 'center';
}

export function SettingsIdentityHeader({
  displayName,
  statusLabel,
  isPro,
  align = 'start',
}: SettingsIdentityHeaderProps) {
  const centered = align === 'center';

  return (
    <div
      data-testid="settings-identity-header"
      className={`flex gap-2 ${centered ? 'items-center text-center' : 'items-start'}`}
    >
      <p className={`font-bold text-ink-primary dark:text-dark-ink-primary ${centered ? 'text-xl' : 'text-lg'}`}>
        {displayName}
      </p>

      <div
        className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 ${
          isPro
            ? 'border border-primary-200 bg-primary-50 text-primary-600 dark:border-dark-primary-300 dark:bg-dark-primary-900 dark:text-dark-primary-400'
            : 'border border-border-subtle bg-surface-page text-ink-tertiary dark:border-dark-border-subtle dark:bg-dark-surface-page dark:text-dark-ink-tertiary'
        }`}
      >
        <span
          className={`h-2 w-2 rounded-full ${isPro ? 'bg-primary-500 dark:bg-dark-primary-500' : 'bg-ink-muted dark:bg-dark-ink-muted'}`}
        />
        <span className="text-xs font-semibold">{statusLabel}</span>
      </div>
    </div>
  );
}
