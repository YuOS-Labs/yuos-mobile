import { useState } from "react";
import { useRouter } from "expo-router";
import { ArrowLeft, ChevronDown, Mail } from '../../../components/ui/symbols';
import { FAQ_ITEMS, SUPPORT_URL } from "../../../constants/help";

function FAQItem({
  question,
  answer,
  showBorder,
}: {
  question: string;
  answer: string;
  showBorder: boolean;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div>
      {showBorder && <div className="border-t border-border-subtle" />}
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center justify-between p-4 text-left cursor-pointer hover:bg-surface-sunken transition-colors"
        aria-expanded={expanded}
      >
        <span className="text-[15px] font-medium text-ink-secondary pr-3">
          {question}
        </span>
        <ChevronDown
          size={16}
          className={`text-ink-muted flex-shrink-0 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
        />
      </button>
      {expanded && (
        <div className="px-4 pb-4">
          <p className="text-sm text-ink-tertiary leading-relaxed">{answer}</p>
        </div>
      )}
    </div>
  );
}

export default function HelpWebScreen() {
  const router = useRouter();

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
        <h1 className="text-2xl font-bold text-ink-primary">Help Center</h1>
      </div>
      <p className="text-sm text-ink-tertiary mb-6">
        Frequently asked questions and support.
      </p>

      {/* FAQ Section */}
      <div className="mb-8">
        <p className="text-xs font-semibold uppercase tracking-wider text-ink-tertiary mb-3">
          FAQ
        </p>
        <div className="bg-surface-raised rounded-xl border border-border shadow-xs overflow-hidden">
          {FAQ_ITEMS.map((item, index) => (
            <FAQItem
              key={item.question}
              question={item.question}
              answer={item.answer}
              showBorder={index > 0}
            />
          ))}
        </div>
      </div>

      {/* Contact Section */}
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-ink-tertiary mb-3">
          Contact
        </p>
        <div className="bg-surface-raised rounded-xl border border-border shadow-xs p-5">
          <div className="flex items-center gap-3 mb-4">
            <div className="h-9 w-9 rounded-lg bg-surface-sunken flex items-center justify-center flex-shrink-0">
              <Mail size={18} className="text-ink-tertiary" />
            </div>
            <div className="flex-1">
              <p className="text-[15px] font-semibold text-ink-primary">
                Need more help?
              </p>
              <p className="text-sm text-ink-tertiary">
                Ask on the Yu OS issue tracker
              </p>
            </div>
          </div>
          <a
            href={SUPPORT_URL}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-center gap-2 rounded-lg bg-primary-50 border border-primary-100 p-3 hover:bg-primary-100 transition-colors"
          >
            <Mail size={16} className="text-primary-600" />
            <span className="text-sm font-medium text-primary-600">
              Report an issue on GitHub
            </span>
          </a>
        </div>
      </div>
    </div>
  );
}
