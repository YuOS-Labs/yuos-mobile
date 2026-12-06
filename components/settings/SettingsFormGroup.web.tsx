import type { ReactNode } from 'react';

/** Form group card with dividers — per settings-redesign-spec §4.1 */
export function SettingsFormGroup({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-border-subtle dark:border-dark-border-subtle bg-surface-raised dark:bg-dark-surface-raised divide-y divide-border-subtle dark:divide-dark-border-subtle overflow-hidden">
      {children}
    </div>
  );
}

/** Single row inside a FormGroup — label+description on left, control on right */
export function SettingsRow({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-6 px-5 py-4">
      <div className="min-w-0">
        <p className="text-sm font-medium text-ink-primary dark:text-dark-ink-primary">{label}</p>
        {description && (
          <p className="text-sm text-ink-tertiary dark:text-dark-ink-tertiary mt-0.5">{description}</p>
        )}
      </div>
      {children && <div className="flex-shrink-0">{children}</div>}
    </div>
  );
}

/** Section header above a form group */
export function SectionHeader({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <div className="mb-8">
      <h2 className="text-xl font-semibold text-ink-primary dark:text-dark-ink-primary">{title}</h2>
      {description && (
        <p className="text-sm text-ink-secondary dark:text-dark-ink-secondary mt-1">{description}</p>
      )}
    </div>
  );
}
