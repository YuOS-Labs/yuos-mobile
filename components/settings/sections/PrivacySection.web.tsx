import { useState } from 'react';
import { ChevronDown } from '../../ui/symbols';
import { SectionHeader } from '../SettingsFormGroup.web';
import { PRIVACY_SECTIONS } from '../../../constants/privacy';

export function PrivacySection() {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const toggle = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div>
      <SectionHeader title="Privacy" description="Data handling and security" />

      <div className="rounded-xl border border-border-subtle dark:border-dark-border-subtle bg-surface-raised dark:bg-dark-surface-raised divide-y divide-border-subtle dark:divide-dark-border-subtle overflow-hidden">
        {PRIVACY_SECTIONS.map((section) => {
          const isOpen = expanded.has(section.key);
          return (
            <div key={section.key}>
              <button
                type="button"
                onClick={() => toggle(section.key)}
                aria-expanded={isOpen}
                className="w-full flex items-center justify-between py-3 px-4 text-sm font-medium text-ink-primary dark:text-dark-ink-primary hover:bg-surface-sunken dark:hover:bg-dark-surface-sunken transition-colors"
              >
                <span>{section.title}</span>
                <ChevronDown
                  size={16}
                  className={`text-ink-muted dark:text-dark-ink-muted transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
                />
              </button>
              <div
                className={`overflow-hidden transition-[max-height] duration-200 ease-out ${isOpen ? 'max-h-96' : 'max-h-0'}`}
                role="region"
              >
                <p className="px-4 pb-3 text-sm text-ink-secondary dark:text-dark-ink-secondary leading-relaxed">
                  {section.description}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
