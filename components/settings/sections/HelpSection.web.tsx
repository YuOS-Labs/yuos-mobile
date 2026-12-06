import { useState } from 'react';
import { ChevronDown, Mail } from '../../ui/symbols';
import { SectionHeader } from '../SettingsFormGroup.web';
import { FAQ_ITEMS, SUPPORT_URL } from '../../../constants/help';

export function HelpSection() {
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
      <SectionHeader title="Help" description="FAQ and support" />

      {/* FAQ Accordion */}
      <div className="rounded-xl border border-border-subtle dark:border-dark-border-subtle bg-surface-raised dark:bg-dark-surface-raised divide-y divide-border-subtle dark:divide-dark-border-subtle overflow-hidden">
        {FAQ_ITEMS.map((item) => {
          const isOpen = expanded.has(item.question);
          return (
            <div key={item.question}>
              <button
                type="button"
                onClick={() => toggle(item.question)}
                aria-expanded={isOpen}
                className="w-full flex items-center justify-between py-3 px-4 text-sm font-medium text-ink-primary dark:text-dark-ink-primary hover:bg-surface-sunken dark:hover:bg-dark-surface-sunken transition-colors"
              >
                <span>{item.question}</span>
                <ChevronDown
                  size={16}
                  className={`text-ink-muted dark:text-dark-ink-muted flex-shrink-0 ml-2 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
                />
              </button>
              <div
                className={`overflow-hidden transition-[max-height] duration-200 ease-out ${isOpen ? 'max-h-96' : 'max-h-0'}`}
                role="region"
              >
                <p className="px-4 pb-3 text-sm text-ink-secondary dark:text-dark-ink-secondary leading-relaxed">
                  {item.answer}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Contact support */}
      <div className="mt-8 text-center">
        <p className="text-sm font-medium text-ink-primary dark:text-dark-ink-primary">Still need help?</p>
        <p className="text-sm text-ink-tertiary dark:text-dark-ink-tertiary mt-1">
          Ask on the Yu OS issue tracker.
        </p>
        <a
          href={SUPPORT_URL}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-2 mt-3 px-4 py-2 text-sm font-medium rounded-lg bg-surface-sunken dark:bg-dark-surface-sunken text-ink-primary dark:text-dark-ink-primary border border-border dark:border-dark-border hover:bg-surface-page dark:hover:bg-dark-surface-page transition-colors"
        >
          <Mail size={16} />
          Report an Issue
        </a>
      </div>
    </div>
  );
}
