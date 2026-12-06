import { useState, useRef, useEffect } from 'react';
import { CalendarCheck, Bell, Calendar, MessageSquare, Plus, X, type SymbolIcon } from '../ui/symbols';

interface DefaultPrompt {
  text: string;
  category: string;
  icon: SymbolIcon;
}

const DEFAULT_PROMPTS: DefaultPrompt[] = [
  { text: 'Plan my day', category: 'Productivity', icon: CalendarCheck },
  { text: 'Set a reminder for tomorrow at 9am', category: 'Productivity', icon: Bell },
  { text: "What's on my schedule today?", category: 'Calendar', icon: Calendar },
];

const STORAGE_KEY = 'yu-custom-prompts';
const MAX_CUSTOM_PROMPTS = 10;

function useCustomPrompts() {
  const [prompts, setPrompts] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });

  const addPrompt = (text: string) => {
    if (prompts.length >= MAX_CUSTOM_PROMPTS || !text.trim()) return;
    const updated = [...prompts, text.trim()];
    setPrompts(updated);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  };

  const removePrompt = (index: number) => {
    const updated = prompts.filter((_, i) => i !== index);
    setPrompts(updated);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  };

  return { prompts, addPrompt, removePrompt, canAddMore: prompts.length < MAX_CUSTOM_PROMPTS };
}

interface QuickPromptsProps {
  onPromptClick: (text: string) => void;
}

export function QuickPrompts({ onPromptClick }: QuickPromptsProps) {
  const { prompts: customPrompts, addPrompt, removePrompt, canAddMore } = useCustomPrompts();
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isEditing]);

  const handleSave = () => {
    if (editText.trim()) {
      addPrompt(editText);
    }
    setEditText('');
    setIsEditing(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSave();
    } else if (e.key === 'Escape') {
      setEditText('');
      setIsEditing(false);
    }
  };

  return (
    <section>
      <h3 className="text-[11px] font-medium text-ink-muted dark:text-dark-ink-muted uppercase tracking-[0.05em] px-4 pt-4 pb-2">
        Quick Prompts
      </h3>
      <div className="flex flex-col gap-0.5 px-2">
        {/* Default prompts */}
        {DEFAULT_PROMPTS.map((prompt, i) => {
          const Icon = prompt.icon;
          return (
            <button
              key={i}
              onClick={() => onPromptClick(prompt.text)}
              className="flex items-center gap-2 h-9 px-3 rounded-lg text-[13px] text-ink-secondary dark:text-dark-ink-secondary hover:bg-surface-muted dark:hover:bg-dark-surface-muted active:bg-primary-50 dark:active:bg-dark-primary-50 active:text-primary-700 dark:active:text-dark-primary-700 transition-colors duration-100 text-left"
            >
              <Icon size={14} className="flex-shrink-0 text-ink-tertiary dark:text-dark-ink-tertiary" />
              <span className="truncate">{prompt.text}</span>
            </button>
          );
        })}

        {/* Custom prompts */}
        {customPrompts.map((text, i) => (
          <div key={`custom-${i}`} className="group flex items-center">
            <button
              onClick={() => onPromptClick(text)}
              className="flex-1 flex items-center gap-2 h-9 px-3 rounded-lg text-[13px] text-ink-secondary dark:text-dark-ink-secondary hover:bg-surface-muted dark:hover:bg-dark-surface-muted active:bg-primary-50 dark:active:bg-dark-primary-50 active:text-primary-700 dark:active:text-dark-primary-700 transition-colors duration-100 text-left"
            >
              <MessageSquare size={14} className="flex-shrink-0 text-primary-600 dark:text-dark-primary-600" />
              <span className="truncate">{text}</span>
            </button>
            <button
              onClick={() => removePrompt(i)}
              className="opacity-0 group-hover:opacity-100 p-1 rounded text-ink-muted hover:text-status-error transition-all"
              aria-label="Remove prompt"
            >
              <X size={12} />
            </button>
          </div>
        ))}

        {/* Add custom prompt */}
        {canAddMore &&
          (isEditing ? (
            <div className="flex items-center gap-2 h-9 px-3">
              <Plus size={14} className="flex-shrink-0 text-ink-muted dark:text-dark-ink-muted" />
              <input
                ref={inputRef}
                type="text"
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                onKeyDown={handleKeyDown}
                onBlur={handleSave}
                placeholder="Type a prompt…"
                maxLength={200}
                className="flex-1 bg-transparent text-[13px] text-ink-primary dark:text-dark-ink-primary placeholder:text-ink-muted dark:placeholder:text-dark-ink-muted outline-none"
              />
            </div>
          ) : (
            <button
              onClick={() => setIsEditing(true)}
              className="flex items-center gap-2 h-9 px-3 rounded-lg text-[13px] text-ink-muted dark:text-dark-ink-muted italic hover:bg-surface-muted dark:hover:bg-dark-surface-muted transition-colors duration-100"
            >
              <Plus size={14} className="flex-shrink-0" />
              <span>Add custom prompt</span>
            </button>
          ))}
      </div>
    </section>
  );
}
