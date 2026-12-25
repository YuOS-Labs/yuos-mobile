import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Linking, Platform, Image as RNImage, ScrollView, StyleSheet, Text, View, type TextStyle } from 'react-native';
import { Image } from 'expo-image';
import MarkdownIt, { type Env, type Token } from 'markdown-it';
import ReAnimated, { FadeIn } from 'react-native-reanimated';
import { DURATION } from '../../constants/motion';
import { useThemeColors } from '../../hooks/useThemeColors';
import { copyToClipboard } from '../../lib/clipboard';
import { useTransferStore } from '../../services/transfers';
import { Icon } from '../ui/Icon';
import { Swap, Tap, Tick } from '../ui/motion';

const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });

// A line of text over "---" is a paragraph and a rule: nobody underlines titles in a chat,
// and while a list is being written its first dash would turn the line above into one.
const markdown = new MarkdownIt({ typographer: true }).disable('lheading');
/** Finds only the blocks, for `split`. */
const outline = new MarkdownIt().disable(['lheading', 'inline']);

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

/** Wraps bare URLs, phone numbers and addresses in Markdown links. */
function linkify(text: string): string {
  const kept: string[] = [];
  const keep = (match: string) => `\x00P${kept.push(match) - 1}\x00`;
  return text
    .replace(/```[\s\S]*?(?:```|$)|`[^`\n]+`/g, keep)
    .replace(/\[([^\]]*)\]\([^)]+\)/g, keep)
    .replace(/(https?:\/\/[^\s<>"')\]]+|www\.[^\s<>"')\]]+)/g, (url) =>
      keep(`[${url}](${url.startsWith('www.') ? `https://${url}` : url})`),
    )
    .replace(ADDRESS_RE, (address) => `[${address}](${buildMapUri(address)})`)
    .replace(PHONE_RE, (phone) => `[${phone}](tel:${phone.replace(/[^\d+]/g, '')})`)
    .replace(/\x00P(\d+)\x00/g, (_, index) => kept[Number(index)]);
}

interface Outline {
  /** The text of each top-level block. */
  parts: string[];
  references: Env['references'];
  /** How many of the last blocks more text can still change: a "2" may yet become the next item of the list above it. */
  open: number;
  /** The source before those. */
  settled: string;
}

const EMPTY: Outline = { parts: [], references: undefined, open: 0, settled: '' };

/** Finds the top-level blocks of a text, going on from where it was before it grew. */
function split(source: string, before: Outline): Outline {
  const text = source.replace(/\r\n?/g, '\n');
  const { parts, references, open, settled } = text.startsWith(before.settled) ? before : EMPTY;
  const env: Env = {};
  const lines = text.slice(settled.length).split('\n');
  const found = outline.parse(lines.join('\n'), env).filter((t) => t.map && t.level === 0 && t.nesting >= 0);
  const last = found.slice(-2);
  const done = lines.slice(0, last[0]?.map![0] ?? 0);
  return {
    parts: [...parts.slice(0, parts.length - open), ...found.map((t) => lines.slice(t.map![0], t.map![1]).join('\n'))],
    references: env.references ? { ...references, ...env.references } : references,
    open: last.length,
    settled: settled + done.map((line) => `${line}\n`).join(''),
  };
}

/** Closes what is still open in a text being written, so that no bare marks flash by. */
function closed(text: string): string {
  if (/^\s*(```|~~~)/.test(text)) return text;
  const bare = text
    .replace(/(!?)\[([^\]]*)(\](\([^)]*)?)?$/, (_, image, label) => (image ? '' : label))
    .replace(/[*`]+$/, '');
  const mark = ['**', '`'].find((m) => bare.split(m).length % 2 === 0);
  return mark ? bare.trimEnd() + mark : bare;
}

interface Node {
  token: Token;
  children: Node[];
}

function tree(tokens: Token[]): Node[] {
  const root: Node[] = [];
  const open = [root];
  for (const token of tokens) {
    if (token.nesting < 0) {
      open.pop();
      continue;
    }
    const node = { token, children: tree(token.children ?? []) };
    open[open.length - 1].push(node);
    if (token.nesting > 0) open.push(node.children);
  }
  return root;
}

const attribute = (token: Token, name: string) => String(token.attrGet(name) ?? '');

const plain = (nodes: Node[]): string => nodes.map((n) => n.token.content || plain(n.children)).join('');

function openLink(url: string) {
  if (url.startsWith('/')) {
    void useTransferStore.getState().open(decodeURIComponent(url));
  } else if (/^(https?|mailto|tel|maps|geo):/i.test(url)) {
    Linking.openURL(url).catch(() => {});
  }
}

function useStyles() {
  const { chat, ink, primary, glass, surface } = useThemeColors();
  return useMemo(() => {
    const text: TextStyle = { fontSize: 16, lineHeight: 24, color: chat.assistantText };
    const title = (fontSize: number): TextStyle => ({
      fontSize,
      lineHeight: Math.round(fontSize * 1.3),
      fontWeight: '600',
      letterSpacing: fontSize > 17 ? -0.3 : 0,
      color: ink.primary,
    });
    return {
      text,
      quoted: { ...text, color: ink.secondary },
      cell: { ...text, fontSize: 15, lineHeight: 21 },
      titles: { h1: title(22), h2: title(19), h3: title(17), h4: title(16), h5: title(15), h6: title(14) } as Record<string, TextStyle>,
      strong: { fontWeight: '600' } as TextStyle,
      em: { fontStyle: 'italic' } as TextStyle,
      struck: { textDecorationLine: 'line-through' } as TextStyle,
      link: { color: primary[600] } as TextStyle,
      code: { fontFamily: MONO, fontSize: 14, color: ink.primary, backgroundColor: surface.sunken } as TextStyle,
      marker: { ...text, color: ink.muted, fontVariant: ['tabular-nums'] } as TextStyle,
      line: glass.hairline,
      bar: ink.faint,
    };
  }, [chat, ink, primary, glass, surface]);
}

type Styles = ReturnType<typeof useStyles>;

/** The letters at the end of a text being written that are still faint. */
export const EDGE = 9;

/** The words of a line. `edge` is how far the pen is past their end, if they are being written. */
function words(nodes: Node[], s: Styles, edge?: number): ReactNode[] {
  return nodes.map(({ token, children }, i) => {
    const last = i === nodes.length - 1 ? edge : undefined;
    switch (token.type) {
      case 'text': {
        if (last === undefined || last === EDGE) return token.content;
        const letters = [...token.content];
        const dry = Math.max(0, letters.length - (EDGE - last));
        return (
          <Text key={i}>
            {letters.slice(0, dry).join('')}
            {letters.slice(dry).map((letter, n, wet) => (
              <Text key={n} style={{ opacity: (wet.length - n + last) / (EDGE + 1) }}>{letter}</Text>
            ))}
          </Text>
        );
      }
      case 'softbreak':
      case 'hardbreak':
        return '\n';
      case 'code_inline':
        return <Text key={i} style={s.code}>{token.content}</Text>;
      case 'strong_open':
        return <Text key={i} style={s.strong}>{words(children, s, last)}</Text>;
      case 'em_open':
        return <Text key={i} style={s.em}>{words(children, s, last)}</Text>;
      case 's_open':
        return <Text key={i} style={s.struck}>{words(children, s, last)}</Text>;
      case 'link_open':
        return (
          <Text key={i} style={s.link} onPress={() => openLink(attribute(token, 'href'))}>
            {words(children, s, last)}
          </Text>
        );
      default:
        return token.content;
    }
  });
}

/** A paragraph; its pictures stand between the lines. */
function paragraph(nodes: Node[], key: number, s: Styles, edge?: number): ReactNode {
  const isImage = (node?: Node) => node?.token.type === 'image';
  if (!nodes.some(isImage)) return <Text key={key} style={s.text}>{words(nodes, s, edge)}</Text>;
  const parts: Node[][] = [];
  nodes.forEach((node, i) => {
    if (node.token.type === 'softbreak' && (isImage(nodes[i - 1]) || isImage(nodes[i + 1]))) return;
    if (isImage(node) || isImage(parts[parts.length - 1]?.[0]) || !parts.length) parts.push([node]);
    else parts[parts.length - 1].push(node);
  });
  return (
    <View key={key} style={{ gap: 12 }}>
      {parts.map((part, i) =>
        isImage(part[0]) ? (
          <Picture key={i} uri={attribute(part[0].token, 'src')} alt={part[0].token.content} />
        ) : (
          <Text key={i} style={s.text}>{words(part, s, i === parts.length - 1 ? edge : undefined)}</Text>
        ),
      )}
    </View>
  );
}

function blocks(nodes: Node[], s: Styles, edge?: number): ReactNode[] {
  return nodes.map(({ token, children }, i) => {
    const last = i === nodes.length - 1 ? edge : undefined;
    switch (token.type) {
      case 'paragraph_open':
        return paragraph(children[0].children, i, s, last);
      case 'heading_open':
        return (
          <Text key={i} style={s.titles[token.tag]} accessibilityRole="header">
            {words(children[0].children, s, last)}
          </Text>
        );
      case 'bullet_list_open':
      case 'ordered_list_open': {
        const first = token.tag === 'ol' ? Number(attribute(token, 'start') || 1) : null;
        const width = first === null ? 18 : 12 + 9.5 * String(first + children.length - 1).length;
        return (
          <View key={i} style={{ gap: 6 }}>
            {children.map((item, n) => (
              <View key={n} style={{ flexDirection: 'row' }}>
                <Text style={[s.marker, { width }]}>{first === null ? '•' : `${first + n}.`}</Text>
                <View style={{ flex: 1, gap: 6 }}>{blocks(item.children, s, n === children.length - 1 ? last : undefined)}</View>
              </View>
            ))}
          </View>
        );
      }
      case 'blockquote_open':
        return (
          <View key={i} style={{ gap: 8, paddingLeft: 14, borderLeftWidth: 2, borderLeftColor: s.bar }}>
            {blocks(children, { ...s, text: s.quoted }, last)}
          </View>
        );
      case 'fence':
      case 'code_block':
        return <Code key={i} code={token.content.trimEnd()} language={token.info.split(' ')[0]} />;
      case 'table_open':
        return <Table key={i} rows={children.flatMap((part) => part.children)} s={s} />;
      case 'hr':
        return <View key={i} style={{ height: StyleSheet.hairlineWidth, marginVertical: 6, backgroundColor: s.line }} />;
      default:
        return null;
    }
  });
}

/** How wide a text is in letters; Chinese ones take two. */
const letters = (text: string) => [...text].reduce((sum, letter) => sum + (letter > '\u2e80' ? 2 : 1), 0);

function Table({ rows, s }: { rows: Node[]; s: Styles }) {
  const widths = rows[0].children.map((_, c) =>
    Math.min(220, Math.max(64, ...rows.map((row) => letters(plain(row.children[c].children)) * 8 + 30))),
  );
  return (
    <ScrollView
      horizontal
      alwaysBounceHorizontal={false}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ minWidth: '100%' }}
    >
      <View style={{ flexGrow: 1 }}>
        {rows.map((row, r) => (
          <View
            key={r}
            style={{ flexDirection: 'row', borderColor: s.line, borderBottomWidth: r < rows.length - 1 ? StyleSheet.hairlineWidth : 0 }}
          >
            {row.children.map((cell, c) => (
              <Text
                key={c}
                style={[
                  s.cell,
                  r === 0 && s.strong,
                  {
                    width: widths[c],
                    flexGrow: widths[c],
                    paddingVertical: 9,
                    paddingRight: c < widths.length - 1 ? 16 : 0,
                    textAlign: (/right|center/.exec(attribute(cell.token, 'style'))?.[0] ?? 'left') as TextStyle['textAlign'],
                  },
                ]}
              >
                {words(cell.children[0].children, s)}
              </Text>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function Code({ code, language }: { code: string; language: string }) {
  const { ink, surface } = useThemeColors();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <View style={{ borderRadius: 14, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: surface.sunken }}>
      {!!language && <Text style={{ paddingTop: 11, paddingLeft: 14, fontSize: 12, lineHeight: 16, color: ink.muted }}>{language}</Text>}
      <ScrollView
        horizontal
        alwaysBounceHorizontal={false}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingLeft: 14, paddingRight: language ? 14 : 44, paddingTop: language ? 8 : 12, paddingBottom: 12 }}
      >
        <Text style={{ fontFamily: MONO, fontSize: 13, lineHeight: 20, color: ink.primary }}>{code}</Text>
      </ScrollView>
      <Tap
        onPress={() => {
          copyToClipboard(code);
          setCopied(true);
        }}
        accessibilityLabel="Copy code"
        style={{ position: 'absolute', top: 0, right: 0, width: 44, height: language ? 38 : 44, alignItems: 'center', justifyContent: 'center', backgroundColor: surface.sunken }}
      >
        <Swap id={copied ? 'copied' : 'copy'}>
          {copied ? <Tick size={18} color={ink.primary} /> : <Icon name="content_copy" size={16} color={ink.muted} />}
        </Swap>
      </Tap>
    </View>
  );
}

/** Shown at its own size once that is known, and not at all if it can't be loaded. */
function Picture({ uri, alt }: { uri: string; alt: string }) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const allowed = /^(https?:|data:image\/(png|gif|jpeg);base64)/i.test(uri);
  useEffect(() => {
    let current = true;
    // expo-image has no `getSize`.
    if (allowed) RNImage.getSize(uri, (width, height) => current && setSize({ width, height }), () => {});
    return () => {
      current = false;
    };
  }, [uri, allowed]);
  if (!size) return null;
  return (
    <View style={{ maxWidth: size.width }}>
      <Image
        source={{ uri }}
        style={{ width: '100%', aspectRatio: size.width / size.height, borderRadius: 14 }}
        cachePolicy="memory-disk"
        recyclingKey={uri}
        transition={150}
        accessible={!!alt}
        accessibilityLabel={alt || undefined}
      />
    </View>
  );
}

const Block = memo(function Block({ text, references, edge }: { text: string; references: Env['references']; edge?: number }) {
  const s = useStyles();
  const live = edge !== undefined;
  const [arriving] = useState(live);
  const nodes = useMemo(
    () => tree(markdown.parse(linkify(live ? closed(text) : text), { references })),
    [text, references, live],
  );
  const content = blocks(nodes, s, edge);
  if (!arriving) return <View>{content}</View>;
  return <ReAnimated.View entering={FadeIn.duration(DURATION.base)}>{content}</ReAnimated.View>;
});

/** The Markdown of a reply. `edge` is how far the pen is past its end, up to `EDGE`, if it is being written. */
export function MarkdownRenderer({ content, edge }: { content: string; edge?: number }) {
  const outlined = useRef(EMPTY);
  const { parts, references } = useMemo(() => (outlined.current = split(content, outlined.current)), [content]);
  return (
    <View style={{ gap: 12 }}>
      {parts.map((text, i) => (
        <Block key={i} text={text} references={references} edge={i === parts.length - 1 ? edge : undefined} />
      ))}
    </View>
  );
}
