import { useMemo, useCallback, useState, useEffect } from 'react';
import { View, Image as RNImage, Dimensions, Linking, Platform } from 'react-native';
import { Image } from 'expo-image';
import Markdown from 'react-native-markdown-display';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useTransferStore } from '../../services/transfers';


interface MarkdownRendererProps {
  content: string;
}

const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' });
const MAX_IMAGE_WIDTH = Dimensions.get('window').width * 0.92 - 32; // bubble width minus padding

// ── Auto-linkify patterns for content preprocessing ─────────────────
const PHONE_RE =
  /(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})[-.\s]?\d{3}[-.\s]?\d{4}/g;

const ADDRESS_RE =
  /(?<!\[.*?)\d{1,6}\s+[\w\s.]+(?:Street|St|Avenue|Ave|Boulevard|Blvd|Drive|Dr|Road|Rd|Lane|Ln|Court|Ct|Way|Place|Pl|Circle|Cir|Trail|Trl|Parkway|Pkwy|Highway|Hwy)\.?,?\s+[\w\s.]+,\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?/gi;

function buildMapUri(address: string): string {
  const encoded = encodeURIComponent(address);
  return Platform.select({
    ios: `maps://maps.apple.com/?q=${encoded}`,
    default: `https://www.google.com/maps/search/?api=1&query=${encoded}`,
  })!;
}

/** Wrap bare URLs, phone numbers, and addresses in markdown links. */
function preprocessContent(text: string): string {
  // Protect code blocks from linkification
  const protected_: string[] = [];
  const protect = (match: string): string => {
    protected_.push(match);
    return `\x00P${protected_.length - 1}\x00`;
  };

  let result = text;

  // 1. Protect code blocks
  result = result.replace(/```[\s\S]*?```|`[^`\n]+`/g, protect);

  // 2. Protect existing markdown links [text](url)
  result = result.replace(/\[([^\]]*)\]\([^)]+\)/g, protect);

  // 3. Protect bare URLs (wrap them into links, then protect)
  result = result.replace(
    /(https?:\/\/[^\s<>"')\]]+|www\.[^\s<>"')\]]+)/g,
    (match) => {
      const url = match.startsWith('www.') ? `https://${match}` : match;
      return protect(`[${match}](${url})`);
    },
  );

  // 4. Now safe to linkify addresses and phone numbers (URLs are protected)
  ADDRESS_RE.lastIndex = 0;
  result = result.replace(ADDRESS_RE, (match) => {
    return `[${match}](${buildMapUri(match)})`;
  });

  PHONE_RE.lastIndex = 0;
  result = result.replace(PHONE_RE, (match) => {
    const digits = match.replace(/[^\d+]/g, '');
    return `[${match}](tel:${digits})`;
  });

  // 5. Restore all protected content
  result = result.replace(/\x00P(\d+)\x00/g, (_, idx) => protected_[parseInt(idx)]);

  return result;
}

/** Auto-sizing image: fetches real dimensions, renders nothing on failure. */
function AutoImage({ uri, alt, style }: { uri: string; alt?: string; style?: any }) {
  const [layout, setLayout] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    // expo-image has no `getSize`; RN's Image still provides the metadata probe.
    RNImage.getSize(
      uri,
      (w: number, h: number) => {
        if (cancelled) return;
        const scale = Math.min(MAX_IMAGE_WIDTH / w, 1);
        setLayout({ w: w * scale, h: h * scale });
      },
      () => { /* load failed — stay invisible */ },
    );
    return () => { cancelled = true; };
  }, [uri]);

  if (!layout) return null;

  return (
    <Image
      source={{ uri }}
      style={[style, { width: layout.w, height: layout.h }]}
      contentFit="contain"
      cachePolicy="memory-disk"
      recyclingKey={uri}
      transition={150}
      accessible={!!alt}
      accessibilityLabel={alt || undefined}
    />
  );
}

/**
 * Renders markdown content as styled React Native components.
 * Uses design tokens from useThemeColors() for dark mode support.
 * Only used for assistant messages — user messages stay plain text.
 */
export function MarkdownRenderer({ content }: MarkdownRendererProps) {
  const colors = useThemeColors();

  const codeBlockStyle = useMemo(
    () => ({
      backgroundColor: colors.chat.codeBg,
      borderColor: colors.border.default,
      borderWidth: 1,
      borderRadius: 8,
      padding: 12,
      marginVertical: 8,
      fontFamily: MONO_FONT,
      fontSize: 13,
      lineHeight: 20,
      color: colors.ink.primary,
    }),
    [colors],
  );

  const markdownStyles = useMemo(
    () => ({
      body: {
        color: colors.chat.assistantText,
        fontSize: 16,
        lineHeight: 24,
      },

      // Headings
      heading1: {
        color: colors.ink.primary,
        fontSize: 22,
        fontWeight: '700' as const,
        marginTop: 16,
        marginBottom: 8,
      },
      heading2: {
        color: colors.ink.primary,
        fontSize: 19,
        fontWeight: '600' as const,
        marginTop: 14,
        marginBottom: 6,
      },
      heading3: {
        color: colors.ink.primary,
        fontSize: 17,
        fontWeight: '600' as const,
        marginTop: 12,
        marginBottom: 4,
      },
      heading4: {
        color: colors.ink.primary,
        fontSize: 15,
        fontWeight: '600' as const,
        marginTop: 10,
        marginBottom: 4,
      },
      heading5: {
        color: colors.ink.secondary,
        fontSize: 14,
        fontWeight: '600' as const,
        marginTop: 8,
        marginBottom: 2,
      },
      heading6: {
        color: colors.ink.secondary,
        fontSize: 13,
        fontWeight: '600' as const,
        marginTop: 8,
        marginBottom: 2,
      },

      // Text
      paragraph: { marginTop: 0, marginBottom: 4 },
      strong: { fontWeight: '600' as const },
      em: { fontStyle: 'italic' as const },
      s: { textDecorationLine: 'line-through' as const },

      // Links
      link: {
        color: colors.primary[600],
        textDecorationLine: 'underline' as const,
      },

      // Inline code
      code_inline: {
        backgroundColor: colors.chat.codeBg,
        color: colors.ink.primary,
        fontFamily: MONO_FONT,
        fontSize: 13,
        paddingHorizontal: 5,
        paddingVertical: 2,
        borderRadius: 4,
      },

      // Fenced code blocks (```) and indented code blocks share the same style
      fence: codeBlockStyle,
      code_block: codeBlockStyle,

      // Block quotes
      blockquote: {
        borderLeftWidth: 3,
        borderLeftColor: colors.primary[600] + '60',
        backgroundColor: colors.surface.sunken,
        paddingHorizontal: 12,
        paddingVertical: 4,
        marginVertical: 8,
        borderRadius: 4,
      },

      // Tables
      table: {
        borderWidth: 1,
        borderColor: colors.border.default,
        borderRadius: 8,
        marginVertical: 8,
      },
      thead: { backgroundColor: colors.surface.muted },
      th: {
        borderWidth: 0.5,
        borderColor: colors.border.default,
        padding: 8,
        fontWeight: '600' as const,
      },
      td: {
        borderWidth: 0.5,
        borderColor: colors.border.default,
        padding: 8,
      },

      // Horizontal rule
      hr: {
        backgroundColor: colors.border.default,
        height: 1,
        marginVertical: 16,
      },

      // Lists
      bullet_list: { marginVertical: 4 },
      ordered_list: { marginVertical: 4 },
      list_item: {
        marginVertical: 2,
        flexDirection: 'row' as const,
        flexShrink: 1,
      },
      bullet_list_icon: {
        color: colors.ink.tertiary,
        marginRight: 8,
        flexShrink: 0,
      },
      ordered_list_icon: {
        color: colors.ink.tertiary,
        marginRight: 8,
        flexShrink: 0,
      },
      bullet_list_content: {
        flexShrink: 1,
      },
      ordered_list_content: {
        flexShrink: 1,
      },

      // Images
      image: { borderRadius: 8 },
    }),
    [colors, codeBlockStyle],
  );

  // Custom image rule: fixes library spreading `key` via props, and auto-sizes images
  const rules = useMemo(
    () => ({
      image: (
        node: any,
        _children: any,
        _parent: any,
        styles: any,
        allowedImageHandlers: string[],
        defaultImageHandler: string | null,
      ) => {
        const { src, alt } = node.attributes;
        const show = allowedImageHandlers.some((h: string) =>
          src.toLowerCase().startsWith(h.toLowerCase()),
        );
        if (!show && defaultImageHandler === null) return null;
        const uri = show ? src : `${defaultImageHandler}${src}`;
        return (
          <AutoImage
            key={node.key}
            uri={uri}
            alt={alt}
            style={styles._VIEW_SAFE_image}
          />
        );
      },
    }),
    [],
  );

  const handleLinkPress = useCallback((url: string) => {
    try {
      if (url.startsWith('/')) {
        useTransferStore.getState().open(decodeURIComponent(url));
        return false;
      }
      const parsed = new URL(url);
      const ALLOWED_SCHEMES = ['http:', 'https:', 'mailto:', 'tel:', 'maps:', 'geo:'];
      if (ALLOWED_SCHEMES.includes(parsed.protocol)) {
        Linking.openURL(url).catch(() => {});
      }
    } catch {
      // malformed URL — ignore
    }
    return false;
  }, []);

  // Streaming appends a chunk every ~50ms, so this runs on an ever-growing
  // string. Without memoising, the five regex passes (one with a variable
  // look-behind) re-run on every keystroke of output — O(n^2) on long replies.
  const processedContent = useMemo(() => preprocessContent(content), [content]);

  return (
    <Markdown style={markdownStyles} rules={rules} onLinkPress={handleLinkPress}>
      {processedContent}
    </Markdown>
  );
}
