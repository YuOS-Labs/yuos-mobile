import { useSettingsStore } from '../../../stores/settingsStore';
import { SectionHeader, SettingsFormGroup, SettingsRow } from '../SettingsFormGroup.web';

type Theme = 'light' | 'dark' | 'system';

const THEME_OPTIONS: Array<{ value: Theme; label: string }> = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
];

export function GeneralSection() {
  const colorScheme = useSettingsStore((s) => s.colorScheme);
  const setColorScheme = useSettingsStore((s) => s.setColorScheme);

  return (
    <div>
      <SectionHeader title="General" description="Appearance and behavior" />

      <SettingsFormGroup>
        {/* Theme */}
        <SettingsRow label="Theme" description="Choose your preferred appearance">
          <div className="flex bg-surface-sunken dark:bg-dark-surface-sunken rounded-lg p-0.5">
            {THEME_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setColorScheme(opt.value)}
                className={`px-3 py-1.5 rounded-md text-sm font-medium transition-all duration-150 ${
                  colorScheme === opt.value
                    ? 'bg-white dark:bg-dark-surface-raised text-ink-primary dark:text-dark-ink-primary shadow-sm'
                    : 'text-ink-secondary dark:text-dark-ink-secondary hover:text-ink-primary dark:hover:text-dark-ink-primary'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </SettingsRow>

      </SettingsFormGroup>
    </div>
  );
}
