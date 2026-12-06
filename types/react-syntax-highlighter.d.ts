/**
 * Declarations for react-syntax-highlighter's deep ESM entry points.
 *
 * @types/react-syntax-highlighter only ships a single index.d.ts covering the
 * package root, but MarkdownRenderer.web.tsx imports the light build and the
 * individual language/style modules directly so the web bundle only pulls in
 * the grammars it registers. Those paths have no published types, which left
 * a dozen implicit-any errors in the typecheck.
 */

declare module 'react-syntax-highlighter/dist/esm/prism-light' {
  import type { ComponentType } from 'react';
  import type { SyntaxHighlighterProps } from 'react-syntax-highlighter';

  interface PrismLight extends ComponentType<SyntaxHighlighterProps> {
    registerLanguage(name: string, language: unknown): void;
  }

  const PrismLight: PrismLight;
  export default PrismLight;
}

declare module 'react-syntax-highlighter/dist/esm/styles/prism' {
  export const oneLight: Record<string, React.CSSProperties>;
  export const oneDark: Record<string, React.CSSProperties>;
}

declare module 'react-syntax-highlighter/dist/esm/languages/prism/*' {
  const language: unknown;
  export default language;
}
