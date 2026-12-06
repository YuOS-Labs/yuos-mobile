import { useState, useEffect, useMemo, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import PrismLight from 'react-syntax-highlighter/dist/esm/prism-light';
import { oneLight, oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism';
import javascript from 'react-syntax-highlighter/dist/esm/languages/prism/javascript';
import typescript from 'react-syntax-highlighter/dist/esm/languages/prism/typescript';
import python from 'react-syntax-highlighter/dist/esm/languages/prism/python';
import json from 'react-syntax-highlighter/dist/esm/languages/prism/json';
import bash from 'react-syntax-highlighter/dist/esm/languages/prism/bash';
import css from 'react-syntax-highlighter/dist/esm/languages/prism/css';
import sql from 'react-syntax-highlighter/dist/esm/languages/prism/sql';
import java from 'react-syntax-highlighter/dist/esm/languages/prism/java';
import go from 'react-syntax-highlighter/dist/esm/languages/prism/go';
import yaml from 'react-syntax-highlighter/dist/esm/languages/prism/yaml';
import { colors as tokenColors, darkModeColors } from '../../constants/colors';

PrismLight.registerLanguage('javascript', javascript);
PrismLight.registerLanguage('js', javascript);
PrismLight.registerLanguage('typescript', typescript);
PrismLight.registerLanguage('ts', typescript);
PrismLight.registerLanguage('python', python);
PrismLight.registerLanguage('json', json);
PrismLight.registerLanguage('bash', bash);
PrismLight.registerLanguage('shell', bash);
PrismLight.registerLanguage('css', css);
PrismLight.registerLanguage('sql', sql);
PrismLight.registerLanguage('java', java);
PrismLight.registerLanguage('go', go);
PrismLight.registerLanguage('yaml', yaml);
PrismLight.registerLanguage('yml', yaml);

/** Hoisted to module level to avoid recreating on every render */
const REMARK_PLUGINS = [remarkGfm];

interface MarkdownRendererProps {
  content: string;
}

/**
 * Renders markdown content for web using react-markdown + syntax highlighting.
 * Uses Tailwind dark: classes for dark mode styling.
 * Only used for assistant messages — user messages stay plain text.
 */
export function MarkdownRenderer({ content }: MarkdownRendererProps) {
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    const check = () =>
      setIsDark(document.documentElement.classList.contains('dark'));
    check();
    const observer = new MutationObserver(check);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    return () => observer.disconnect();
  }, []);

  const borderColor = isDark ? darkModeColors.border.default : tokenColors.border.default;

  const markdownComponents = useMemo(
    () => ({
      // Headings
      h1: ({ children }: { children?: ReactNode }) => (
        <h1 className="text-xl font-bold mt-4 mb-2 text-ink-primary dark:text-dark-ink-primary">
          {children}
        </h1>
      ),
      h2: ({ children }: { children?: ReactNode }) => (
        <h2 className="text-lg font-semibold mt-3 mb-2 text-ink-primary dark:text-dark-ink-primary">
          {children}
        </h2>
      ),
      h3: ({ children }: { children?: ReactNode }) => (
        <h3 className="text-base font-semibold mt-2.5 mb-1.5 text-ink-primary dark:text-dark-ink-primary">
          {children}
        </h3>
      ),
      h4: ({ children }: { children?: ReactNode }) => (
        <h4 className="text-[15px] font-semibold mt-2 mb-1 text-ink-primary dark:text-dark-ink-primary">
          {children}
        </h4>
      ),
      h5: ({ children }: { children?: ReactNode }) => (
        <h5 className="text-sm font-semibold mt-2 mb-1 text-ink-secondary dark:text-dark-ink-secondary">
          {children}
        </h5>
      ),
      h6: ({ children }: { children?: ReactNode }) => (
        <h6 className="text-xs font-semibold mt-2 mb-1 text-ink-secondary dark:text-dark-ink-secondary uppercase tracking-wide">
          {children}
        </h6>
      ),

      // Text
      p: ({ children }: { children?: ReactNode }) => <p className="mb-2 last:mb-0">{children}</p>,
      strong: ({ children }: { children?: ReactNode }) => (
        <strong className="font-semibold">{children}</strong>
      ),
      em: ({ children }: { children?: ReactNode }) => <em className="italic">{children}</em>,
      del: ({ children }: { children?: ReactNode }) => (
        <del className="line-through text-ink-tertiary dark:text-dark-ink-tertiary">
          {children}
        </del>
      ),

      // Links — only allow safe URL schemes
      a: ({ href, children }: { href?: string; children?: ReactNode }) => {
        let safe = false;
        try {
          const parsed = new URL(href ?? '');
          safe = ['http:', 'https:', 'mailto:', 'tel:', 'maps:', 'geo:'].includes(parsed.protocol);
        } catch { /* malformed URL */ }
        return safe ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary-600 underline hover:text-primary-700"
          >
            {children}
          </a>
        ) : (
          <span className="text-primary-600 underline">{children}</span>
        );
      },

      // Lists
      ul: ({ children }: { children?: ReactNode }) => (
        <ul className="list-disc pl-5 my-2 space-y-1">{children}</ul>
      ),
      ol: ({ children }: { children?: ReactNode }) => (
        <ol className="list-decimal pl-5 my-2 space-y-1">{children}</ol>
      ),
      li: ({ children }: { children?: ReactNode }) => (
        <li className="text-[15px] leading-relaxed">{children}</li>
      ),

      // Block quotes
      blockquote: ({ children }: { children?: ReactNode }) => (
        <blockquote className="border-l-[3px] border-primary-600/40 bg-surface-sunken dark:bg-dark-surface-sunken pl-3 py-1 my-2 rounded-r italic">
          {children}
        </blockquote>
      ),

      // Horizontal rule
      hr: () => <hr className="border-border dark:border-dark-border my-4" />,

      // Tables
      table: ({ children }: { children?: ReactNode }) => (
        <div className="overflow-x-auto my-2">
          <table className="min-w-full border border-border dark:border-dark-border rounded-lg overflow-hidden">
            {children}
          </table>
        </div>
      ),
      thead: ({ children }: { children?: ReactNode }) => (
        <thead className="bg-surface-muted dark:bg-dark-surface-muted">
          {children}
        </thead>
      ),
      th: ({ children }: { children?: ReactNode }) => (
        <th className="px-3 py-2 text-left text-sm font-semibold border-b border-border dark:border-dark-border">
          {children}
        </th>
      ),
      td: ({ children }: { children?: ReactNode }) => (
        <td className="px-3 py-2 text-sm border-b border-border dark:border-dark-border">
          {children}
        </td>
      ),

      // Images
      img: ({ src, alt }: { src?: string; alt?: string }) => (
        <img
          src={src}
          alt={alt || ''}
          className="rounded-lg max-w-full my-2"
        />
      ),

      // Code: remove default <pre> wrapper so code component handles everything
      pre: ({ children }: { children?: ReactNode }) => <>{children}</>,

      // Code blocks and inline code
      code: ({
        className,
        children,
        style: _style,
        ref: _ref,
        ...props
      }: React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement> & { className?: string }) => {
        const match = /language-(\w+)/.exec(className || '');
        const text = String(children).replace(/\n$/, '');

        // Fenced code block with language
        if (match) {
          return (
            <PrismLight
              language={match[1]}
              style={isDark ? oneDark : oneLight}
              customStyle={{
                borderRadius: '0.5rem',
                fontSize: '0.875rem',
                margin: '0.5rem 0',
                border: `1px solid ${borderColor}`,
              }}
              codeTagProps={{ style: {} }}
            >
              {text}
            </PrismLight>
          );
        }

        // Fenced code block without language (multiline)
        if (text.includes('\n')) {
          return (
            <pre className="bg-chat-code-block-bg dark:bg-dark-chat-code-block-bg border border-border dark:border-dark-border rounded-lg p-3 my-2 overflow-x-auto">
              <code className="text-sm font-mono text-ink-primary dark:text-dark-ink-primary">
                {children}
              </code>
            </pre>
          );
        }

        // Inline code
        return (
          <code
            className="bg-chat-code-bg dark:bg-dark-chat-code-bg text-ink-primary dark:text-dark-ink-primary px-1.5 py-0.5 rounded text-sm font-mono"
            {...props}
          >
            {children}
          </code>
        );
      },
    }),
    [isDark, borderColor],
  );

  return (
    <div className="markdown-body text-[15px] leading-relaxed">
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        components={markdownComponents}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
