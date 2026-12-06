import { useState } from "react";
import { useRouter } from "expo-router";
import { ArrowLeft, Database, Lock, Cloud, Key, ChevronDown } from '../../../components/ui/symbols';
import { PRIVACY_SECTIONS } from "../../../constants/privacy";

const ICONS = { computer: Database, phone: Lock, ai: Cloud, disconnect: Key };
const SECTIONS = PRIVACY_SECTIONS.map((section) => ({ ...section, icon: ICONS[section.key] }));

export default function PrivacyWebScreen() {
  const router = useRouter();
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set());

  const toggleSection = (title: string) => {
    setExpandedSections((prev) => {
      const next = new Set(prev);
      if (next.has(title)) {
        next.delete(title);
      } else {
        next.add(title);
      }
      return next;
    });
  };

  return (
    <div>
      {/* Back link */}
      <button
        onClick={() => router.push("/(tabs)/settings" as any)}
        className="flex items-center gap-1.5 text-sm text-ink-tertiary hover:text-primary-600 transition-colors mb-6 cursor-pointer"
      >
        <ArrowLeft size={16} />
        <span>Settings</span>
      </button>

      {/* Header */}
      <div className="mb-2">
        <h1 className="text-2xl font-bold text-ink-primary">
          Privacy & Security
        </h1>
      </div>
      <p className="text-sm text-ink-tertiary mb-6">
        How Yu handles your data.
      </p>

      {/* Sections — Progressive Disclosure */}
      <div className="bg-surface-raised rounded-xl border border-border shadow-xs overflow-hidden">
        {SECTIONS.map((section, index) => {
          const Icon = section.icon;
          const isExpanded = expandedSections.has(section.title);
          return (
            <div key={section.title}>
              {index > 0 && <div className="border-t border-border-subtle ml-[52px]" />}
              <button
                onClick={() => toggleSection(section.title)}
                className="w-full flex items-center gap-3 p-4 hover:bg-surface-sunken transition-colors text-left cursor-pointer"
                aria-expanded={isExpanded}
              >
                <div className="h-9 w-9 rounded-lg bg-surface-sunken flex items-center justify-center flex-shrink-0">
                  <Icon size={18} className="text-ink-tertiary" />
                </div>
                <span className="flex-1 text-[15px] font-medium text-ink-secondary">
                  {section.title}
                </span>
                <ChevronDown
                  size={16}
                  className={`text-ink-muted transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
                />
              </button>
              {isExpanded && (
                <div className="px-4 pb-4 pl-[52px]">
                  <p className="text-sm text-ink-tertiary leading-relaxed">
                    {section.description}
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>

    </div>
  );
}
